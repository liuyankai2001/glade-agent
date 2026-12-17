import assert from "node:assert/strict";
import { test } from "node:test";
import { createAuthClient } from "../src/authClient.ts";
import { uploadResource } from "../src/library/uploadResource.ts";

const draft = {
  name: "测试资料", category: "gem", note: "",
  file: new File([new Uint8Array([0, 13, 10, 255])], "sample.bin"),
};

test("资料上传使用当前登录凭证，只发送四个表单字段并保留文件原始字节", async (t) => {
  let request;
  t.mock.method(globalThis, "fetch", async (url, init) => {
    request = new Request(new URL(url, "https://example.test"), init);
    return Response.json({ status_code: 201, message: "资料上传成功！" }, { status: 201 });
  });
  const client = createAuthClient("test-token", assert.fail);
  await uploadResource(client.apiFetch, { ...draft, id: "local", pasted: false });
  assert.equal(new URL(request.url).pathname, "/api/resources/upload-resource");
  assert.equal(request.method, "POST");
  assert.equal(request.headers.get("Authorization"), "Bearer test-token");
  assert.match(request.headers.get("Content-Type"), /^multipart\/form-data; boundary=/);
  const fields = await request.formData();
  assert.deepEqual([...fields.keys()].sort(), ["category", "file", "name", "note"]);
  assert.equal(fields.get("name"), draft.name);
  assert.equal(fields.get("category"), draft.category);
  assert.equal(fields.get("note"), "");
  assert.equal(fields.get("file").name, draft.file.name);
  assert.deepEqual(await fields.get("file").arrayBuffer(), await draft.file.arrayBuffer());
});

test("粘贴录入也使用文件字段，保留多行文本及备注", async () => {
  const text = "第一行\n第二行\n";
  const file = new File([text], "测试资料.txt", { type: "text/plain" });
  let form;
  await uploadResource(async (_, init) => {
    form = init.body;
    return Response.json({ status_code: 201 }, { status: 201 });
  }, { ...draft, file, category: "protein", note: "备注" });
  assert.equal(await form.get("file").text(), text);
  assert.equal(form.get("category"), "protein");
  assert.equal(form.get("note"), "备注");
});

test("后端失败、校验错误、网络中断和意外响应都不能当作上传成功", async () => {
  const upload = (response) => uploadResource(async () => response, draft);
  await assert.rejects(upload(Response.json({ message: "上传失败" }, { status: 500 })), /上传失败/);
  await assert.rejects(upload(Response.json({ detail: [{ loc: ["body", "file"] }] }, { status: 422 })), /检查/);
  await assert.rejects(upload(new Response("Too large", { status: 413 })), /过大/);
  await assert.rejects(upload(new Response("<html></html>")));
  await assert.rejects(upload(Response.json({ status_code: 500 }, { status: 201 })));
  await assert.rejects(uploadResource(async () => { throw new TypeError("fetch failed"); }, draft), /网络/);
});
