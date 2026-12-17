import assert from "node:assert/strict";
import { test } from "node:test";
import { createAuthClient } from "../src/authClient.ts";

function jwt(sub = "7", exp = Math.floor(Date.now() / 1000) + 900) {
  const payload = Buffer.from(JSON.stringify({ sub, exp })).toString("base64url");
  return `header.${payload}.signature`;
}

const original = jwt();
const renewed = jwt("7", Math.floor(Date.now() / 1000) + 1800);
const unauthorized = () => Response.json({ detail: "登录已失效，请重新登录。" }, { status: 401 });
const success = (access_token = renewed) => Response.json({ status_code: 200, message: "刷新成功！", access_token });

function setup(t, handle, initial = original) {
  const calls = [];
  const errors = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    const request = new Request(new URL(url, "https://example.test"), options);
    calls.push(request);
    return handle(request, calls.length);
  });
  const client = createAuthClient(initial, (error) => errors.push(error));
  return { client, calls, errors };
}

test("业务请求 401 后用 Cookie 换证，保留上传内容和请求标识，并让后续请求使用新凭证", async (t) => {
  const { client, calls, errors } = setup(t, (request, index) => {
    if (index === 1) return unauthorized();
    if (index === 2) return success();
    return new Response(null, { status: 201 });
  });
  const body = new FormData();
  body.append("file", new File(["sample"], "input.txt"));
  const result = await client.apiFetch("/api/resources", { method: "POST", body });
  assert.equal(result.status, 201);
  await client.apiFetch("/api/projects");
  assert.deepEqual(calls.map((r) => new URL(r.url).pathname),
    ["/api/resources", "/api/auth/refresh", "/api/resources", "/api/projects"]);
  const [first, refresh, retry, next] = calls;
  assert.equal(first.headers.get("Authorization"), `Bearer ${original}`);
  assert.equal(refresh.method, "POST");
  assert.equal(refresh.credentials, "same-origin");
  assert.equal(refresh.headers.has("Authorization"), false);
  assert.equal(refresh.body, null);
  assert.ok(first.headers.get("Idempotency-Key"));
  assert.equal(retry.headers.get("Idempotency-Key"), first.headers.get("Idempotency-Key"));
  assert.equal(retry.method, "POST");
  assert.equal(await (await retry.formData()).get("file").text(), "sample");
  assert.equal(retry.headers.get("Authorization"), `Bearer ${renewed}`);
  assert.equal(next.headers.get("Authorization"), `Bearer ${renewed}`);
  assert.deepEqual(errors, []);
});

test("并发请求和稍晚返回的旧 401 共用一次刷新", async (t) => {
  const late = Promise.withResolvers();
  const { client, calls } = setup(t, (request, index) => {
    if (index === 1) return late.promise;
    if (index <= 3) return unauthorized();
    if (request.url.endsWith("/auth/refresh")) return success();
    return new Response("ok");
  });
  const slow = client.apiFetch("/api/slow");
  const results = await Promise.all([client.apiFetch("/api/a"), client.apiFetch("/api/b")]);
  late.resolve(unauthorized());
  results.push(await slow);
  assert.deepEqual(results.map((r) => r.status), [200, 200, 200]);
  assert.equal(calls.filter((r) => r.url.endsWith("/auth/refresh")).length, 1);
  for (const retry of calls.slice(4)) assert.equal(retry.headers.get("Authorization"), `Bearer ${renewed}`);
});

test("刷新后仍为 401 仅重试一次，通知页面结束登录", async (t) => {
  const { client, calls, errors } = setup(t, (request) =>
    request.url.endsWith("/auth/refresh") ? success() : unauthorized());
  await assert.rejects(client.apiFetch("/api/projects"), { name: "AbortError" });
  assert.equal(calls.length, 3);
  assert.equal(errors.length, 1);
});

for (const [reason, refresh] of [
  ["刷新会话失效", unauthorized],
  ["刷新结果缺少令牌", () => success(" ")],
  ["刷新请求失败", () => new Response(null, { status: 503 })],
  ["其他标签页改用不同账号", () => success(jwt("8"))],
]) {
  test(`${reason}时只通知退出一次，待处理的写入不再发送`, async (t) => {
    const { client, calls, errors } = setup(t, (request) =>
      request.url.endsWith("/auth/refresh") ? refresh() : unauthorized());
    const results = await Promise.allSettled([
      client.apiFetch("/api/projects", { method: "POST" }), client.apiFetch("/api/resources"),
    ]);
    assert.deepEqual(results.map((r) => r.status), ["rejected", "rejected"]);
    assert.equal(errors.length, 1);
    await assert.rejects(client.apiFetch("/api/projects"), { name: "AbortError" });
    assert.equal(calls.length, 3);
  });
}

test("不向外站或登录和刷新接口发送令牌，获取当前用户失败时不递归刷新", async (t) => {
  const { client, calls, errors } = setup(t, () => unauthorized());
  for (const path of ["https://example.org/api/a", "/api/auth/login", "/api/auth/refresh", "/api/auth/logout"]) {
    await assert.rejects(client.apiFetch(path), TypeError);
  }
  await assert.rejects(client.apiFetch("/api/auth/me"), { name: "AbortError" });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].headers.get("Authorization"), `Bearer ${original}`);
  assert.equal(errors.length, 1);
});

test("退出后迟到的刷新结果不能恢复旧会话或重放请求", async (t) => {
  const pending = Promise.withResolvers();
  const started = Promise.withResolvers();
  const { client, calls, errors } = setup(t, (request, index) => {
    if (index === 1) return unauthorized();
    started.resolve();
    return pending.promise;
  });
  const result = client.apiFetch("/api/projects");
  await started.promise;
  client.close();
  assert.equal(calls[1].signal.aborted, true);
  pending.resolve(success());
  await assert.rejects(result, { name: "AbortError" });
  assert.equal(calls.length, 2);
  assert.deepEqual(errors, []);
});

test("取消单个请求不取消共用的刷新，也不会重试被取消的请求", async (t) => {
  const controller = new AbortController();
  const { client, calls } = setup(t, (request, index) => {
    if (index <= 2) return unauthorized();
    if (index === 3) {
      controller.abort();
      return success();
    }
    return new Response("ok");
  });
  const canceled = client.apiFetch("/api/a", { signal: controller.signal });
  const other = client.apiFetch("/api/b");
  await assert.rejects(canceled, { name: "AbortError" });
  assert.equal((await other).status, 200);
  assert.equal(calls.length, 4);
  assert.equal(new URL(calls[3].url).pathname, "/api/b");
});

test("仅过期后恢复操作时刷新，连续操作和新请求等待同一结果，停止监听后不再触发", async (t) => {
  const now = 1_800_000_000;
  t.mock.timers.enable({ apis: ["Date"], now: now * 1000 });
  const pending = Promise.withResolvers();
  const { client, calls } = setup(t, (request, index) =>
    index === 1 ? pending.promise : new Response("ok"), jwt("7", now + 900));
  const page = new EventTarget();
  const stop = client.watchActivity(page);
  page.dispatchEvent(new Event("click"));
  t.mock.timers.tick(901_000);
  assert.equal(calls.length, 0);
  page.dispatchEvent(new Event("focus"));
  page.dispatchEvent(new Event("keydown"));
  const next = client.apiFetch("/api/projects");
  assert.equal(calls.length, 1);
  assert.equal(new URL(calls[0].url).pathname, "/api/auth/refresh");
  const fresh = jwt("7", now + 1801);
  pending.resolve(success(fresh));
  await next;
  assert.equal(calls[1].headers.get("Authorization"), `Bearer ${fresh}`);
  page.dispatchEvent(new Event("click"));
  stop();
  t.mock.timers.tick(901_000);
  page.dispatchEvent(new Event("click"));
  assert.equal(calls.length, 2);
});

test("键盘操作触发的续期失败也会通知页面退出，不依赖业务请求", async (t) => {
  const { client, errors } = setup(t, unauthorized, jwt("7", 1));
  const page = new EventTarget();
  const stop = client.watchActivity(page);
  page.dispatchEvent(new Event("keydown"));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(errors.length, 1);
  stop();
});

test("没有点击事件时，已知令牌过期的上传先刷新，文件只发送一次", async (t) => {
  const { client, calls } = setup(t, (request) =>
    request.url.endsWith("/auth/refresh") ? success() : new Response(null, { status: 201 }), jwt("7", 1));
  const body = new FormData();
  body.append("file", new File(["content"], "sample.txt"));
  await client.apiFetch("/api/resources", { method: "POST", body });
  assert.deepEqual(calls.map((r) => new URL(r.url).pathname), ["/api/auth/refresh", "/api/resources"]);
  assert.equal(calls[1].headers.get("Authorization"), `Bearer ${renewed}`);
});

test("权限不足原样返回，保留已有写入标识和调用方请求头", async (t) => {
  const { client, calls, errors } = setup(t, () => new Response(null, { status: 403 }));
  const headers = new Headers({ "Idempotency-Key": "request-1", "Content-Type": "application/json" });
  const result = await client.apiFetch("/api/projects", { method: "POST", headers, body: "{}" });
  assert.equal(result.status, 403);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].headers.get("Idempotency-Key"), "request-1");
  assert.equal(calls[0].headers.get("Content-Type"), "application/json");
  assert.equal(headers.has("Authorization"), false);
  assert.deepEqual(errors, []);
});
