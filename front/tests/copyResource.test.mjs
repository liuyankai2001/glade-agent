import assert from "node:assert/strict";
import { test } from "node:test";
import { createAuthClient } from "../src/authClient.ts";
import { copyResource } from "../src/library/copyResource.ts";

const system = {
  id: 12, fileId: 35, source: "system", category: "gem", name: "示例资料",
  filename: "original.json", sizeBytes: 10, note: "系统备注", updatedAt: 1,
};
const created = () => Response.json({ status_code: 201, message: "资料复制成功！" }, { status: 201 });

test("复制使用登录凭证，只传资料 ID 和当前版本，两次主动复制有独立的请求标识", async (t) => {
  const requests = [];
  t.mock.method(globalThis, "fetch", async (path, init) => {
    requests.push(new Request(new URL(path, "https://example.test"), init));
    return created();
  });
  const { apiFetch } = createAuthClient("test-token", assert.fail);
  await copyResource(apiFetch, system);
  await copyResource(apiFetch, system);
  assert.equal(requests.length, 2);
  for (const request of requests) {
    assert.equal(request.method, "POST");
    assert.equal(request.url, "https://example.test/api/resources/copy-resource/12");
    assert.equal(request.headers.get("Authorization"), "Bearer test-token");
    assert.equal(request.headers.get("Content-Type"), "application/json");
    assert.ok(request.headers.get("Idempotency-Key"));
    assert.deepEqual(await request.json(), { file_id: 35 });
  }
  assert.notEqual(requests[0].headers.get("Idempotency-Key"), requests[1].headers.get("Idempotency-Key"));
});

test("个人资料不能作为系统副本的来源", async () => {
  let calls = 0;
  await assert.rejects(copyResource(async () => { calls++; return created(); }, { ...system, source: "personal" }), /系统资料/);
  assert.equal(calls, 0);
});

test("区分原件被移除、版本冲突和服务端失败，保留后端错误提示", async () => {
  for (const [status, message] of [[404, "系统资料不存在！"], [409, "资料内容已发生变化，请刷新后重试！"], [500, "资料复制失败！"]]) {
    const send = async () => Response.json({ status_code: status, message }, { status });
    await assert.rejects(copyResource(send, system), { status, message });
  }
  await assert.rejects(copyResource(async () => Response.json({ detail: "Not Found" }, { status: 404 }), system), /接口/);
});

test("只有 HTTP 和业务状态码均为 201 时才能提示成功，结果不明时不自动重发", async () => {
  for (const response of [Response.json({ status_code: 201 }), Response.json({ status_code: 500 }, { status: 201 }),
    new Response("<html></html>", { status: 201 })]) {
    await assert.rejects(copyResource(async () => response, system));
  }
  let calls = 0;
  await assert.rejects(copyResource(async () => { calls++; throw new TypeError("offline"); }, system), /我的资料库/);
  assert.equal(calls, 1);
});

test("退出页面后，迟到的复制响应不会触发成功操作", async () => {
  const controller = new AbortController();
  const result = Promise.withResolvers();
  const pending = copyResource((_, init) => {
    assert.equal(init.signal, controller.signal);
    return result.promise;
  }, system, controller.signal);
  controller.abort();
  result.resolve(created());
  await assert.rejects(pending, { name: "AbortError" });
});
