import assert from "node:assert/strict";
import { test } from "node:test";
import { createAuthClient } from "../src/authClient.ts";
import { deleteResource, pageAfterDeletion } from "../src/library/deleteResource.ts";

const item = { id: 12, fileId: 36, source: "personal", name: "同名资料" };

test("删除只使用资料 ID 和当前登录凭证，204 无正文也能成功", async (t) => {
  const requests = [];
  t.mock.method(globalThis, "fetch", async (path, init) => {
    requests.push(new Request(new URL(path, "https://example.test"), init));
    return new Response(null, { status: 204 });
  });
  const { apiFetch } = createAuthClient("test-token", assert.fail);
  assert.equal(await deleteResource(apiFetch, item), "deleted");
  assert.equal(requests.length, 1);
  const [request] = requests;
  assert.equal(request.url, "https://example.test/api/resources/12");
  assert.equal(request.method, "DELETE");
  assert.equal(request.body, null);
  assert.equal(request.headers.get("Authorization"), "Bearer test-token");
});

test("系统资料、本地 ID 和无效 ID 不发送服务器删除请求", async () => {
  let requests = 0;
  const send = async () => { requests++; return new Response(null, { status: 204 }); };
  await assert.rejects(deleteResource(send, { ...item, source: "system" }), /只读/);
  for (const id of ["12", 0, -1, 1.2, NaN]) {
    await assert.rejects(deleteResource(send, { ...item, id }), /ID/);
  }
  assert.equal(requests, 0);
});

test("区分资料不存在和路由不存在，异常响应不能误报成功", async () => {
  const send = (res) => deleteResource(async () => res, item);
  const missing = Response.json({ status_code: 404, message: "资料不存在！" }, { status: 404 });
  assert.equal(await send(missing), "missing");
  await assert.rejects(send(Response.json({ detail: "Not Found" }, { status: 404 })), /接口/);
  await assert.rejects(send(Response.json({ message: "删除失败" }, { status: 500 })), /删除失败/);
  await assert.rejects(send(new Response("<html></html>")));
  await assert.rejects(send(Response.json({ status_code: 204 })));
  await assert.rejects(deleteResource(async () => { throw new TypeError("fetch failed"); }, item), /网络/);
});

test("离开页面后，迟到的删除响应不能触发成功提示", async () => {
  const controller = new AbortController();
  const late = Promise.withResolvers();
  let signal;
  const pending = deleteResource((_, init) => {
    signal = init.signal;
    return late.promise;
  }, item, controller.signal);
  controller.abort();
  late.resolve(new Response(null, { status: 204 }));
  await assert.rejects(pending, { name: "AbortError" });
  assert.equal(signal.aborted, true);
});

test("删除末页最后一条时按筛选后的总数回到上一页，首页始终保留", () => {
  const page = { page: 2, pageSize: 30, total: 31, scopeTotal: 99 };
  assert.equal(pageAfterDeletion(page), 1);
  assert.equal(pageAfterDeletion({ ...page, total: 32 }), 2);
  assert.equal(pageAfterDeletion({ ...page, page: 1, total: 1 }), 1);
});
