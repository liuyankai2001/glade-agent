import assert from "node:assert/strict";
import { test } from "node:test";
import { createAuthClient } from "../src/authClient.ts";
import { resourceChanges, updateResource } from "../src/library/updateResource.ts";

const item = { id: 12, fileId: 36, source: "personal", category: "protein", name: "原名", note: "原备注" };
const initial = { name: item.name, note: item.note };
const ok = () => Response.json({ status_code: 200, message: "资料修改成功！" });

test("只修改名称或清空备注时不提交正文或文件 ID", async () => {
  const requests = [];
  const send = async (_, init) => { requests.push(JSON.parse(init.body)); return ok(); };
  const rename = resourceChanges(item, { ...initial, name: "  新名  " });
  await updateResource(send, item, rename);
  const clear = resourceChanges(item, { ...initial, note: "", sequence: "第一行\n第二行" }, "第一行\r\n第二行");
  await updateResource(send, item, clear);
  assert.deepEqual(requests, [{ name: "新名" }, { note: "" }]);
});

test("从未读取到的正文不能被空值覆盖，未改动时禁止提交", async () => {
  assert.deepEqual(resourceChanges(item, { ...initial, sequence: "" }), {});
  assert.deepEqual(resourceChanges({ ...item, note: null }, { name: item.name, note: "" }), {});
  const noFetch = assert.fail;
  await assert.rejects(updateResource(noFetch, item, {}), /修改/);
  await assert.rejects(updateResource(noFetch, { ...item, source: "system" }, { note: "x" }), /只读/);
});

test("修改正文时使用原文件 ID，保留原文的空格、换行和登录凭证", async (t) => {
  let request;
  t.mock.method(globalThis, "fetch", async (path, init) => {
    request = new Request(new URL(path, "https://example.test"), init);
    return ok();
  });
  const { apiFetch } = createAuthClient("test-token", assert.fail);
  const draft = { name: "新名称", note: "新备注", sequence: "  第一行\n第二行  \n" };
  await updateResource(apiFetch, item, resourceChanges(item, draft, "原文"));
  assert.equal(request.url, "https://example.test/api/resources/update-resource/12");
  assert.equal(request.method, "PATCH");
  assert.equal(request.headers.get("Authorization"), "Bearer test-token");
  assert.equal(request.headers.get("Content-Type"), "application/json");
  assert.deepEqual(await request.json(), { ...draft, file_id: 36 });
});

test("版本冲突只请求一次，保留草稿与原来的文件 ID", async () => {
  const patch = { sequence: "我的修改" };
  let calls = 0;
  await assert.rejects(updateResource(async (_, init) => {
    calls++;
    assert.deepEqual(JSON.parse(init.body), { sequence: "我的修改", file_id: 36 });
    return Response.json({ message: "版本冲突" }, { status: 409 });
  }, item, patch), { status: 409, message: "版本冲突" });
  assert.equal(calls, 1);
  assert.equal(item.fileId, 36);
  assert.deepEqual(patch, { sequence: "我的修改" });
});

test("无效输入、网络中断、后端错误和异常响应都不显示成功", async () => {
  for (const patch of [{ name: " " }, { sequence: "\n" }, { note: "x\u0000" }]) {
    await assert.rejects(updateResource(assert.fail, item, patch), /不能为空|无效字符/);
  }
  const submit = (response) => updateResource(async () => response, item, { name: "新名称" });
  await assert.rejects(submit(Response.json({ message: "资料不存在！" }, { status: 404 })), { status: 404 });
  await assert.rejects(submit(Response.json({ detail: [{ msg: "text" }] }, { status: 422 })), /检查/);
  await assert.rejects(submit(Response.json({ message: "保存失败" }, { status: 500 })), /保存失败/);
  await assert.rejects(submit(new Response("<html></html>")));
  await assert.rejects(submit(Response.json({ status_code: 500 })));
  await assert.rejects(updateResource(async () => { throw new TypeError("failed"); }, item, { note: "" }), /网络/);
});

test("离开编辑窗口后忽略迟到的保存结果", async () => {
  const controller = new AbortController();
  const deferred = Promise.withResolvers();
  let signal;
  const pending = updateResource((_, init) => {
    signal = init.signal;
    return deferred.promise;
  }, item, { note: "备注" }, controller.signal);
  controller.abort();
  deferred.resolve(ok());
  await assert.rejects(pending, { name: "AbortError" });
  assert.equal(signal.aborted, true);
});
