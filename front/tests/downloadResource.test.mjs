import assert from "node:assert/strict";
import { test } from "node:test";
import { createAuthClient } from "../src/authClient.ts";
import { downloadResource } from "../src/library/downloadResource.ts";

const item = {
  id: 12, fileId: 35, source: "personal", category: "gem", name: "资料显示名",
  filename: "原文件.json", sizeBytes: 4, updatedAt: 1, note: null,
};
const binary = (bytes, headers) => new Response(new Uint8Array(bytes), {
  headers: { "Content-Type": "application/octet-stream", ...headers },
});

test("下载携带当前令牌、资料 ID 和文件版本，保留二进制内容和响应头中的中文文件名", async (t) => {
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    requests.push(new Request(new URL(url, "https://example.test"), init));
    return binary([0, 128, 255, 13], {
      "Content-Disposition": "attachment; filename*=UTF-8''%E6%A8%A1%E5%9E%8B%20A%2B1.json",
      "Content-Length": "4",
    });
  });
  const { apiFetch } = createAuthClient("test-token", assert.fail);
  const file = await downloadResource(apiFetch, item);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, "https://example.test/api/resources/download-resource/12?file_id=35");
  assert.equal(requests[0].method, "GET");
  assert.equal(requests[0].headers.get("Authorization"), "Bearer test-token");
  assert.equal(file.name, "模型 A+1.json");
  assert.deepEqual([...await file.bytes()], [0, 128, 255, 13]);
});

test("系统资料可以下载，超过预览上限时也保留原始文件，缺少有效响应文件名时使用列表文件名", async () => {
  const system = { ...item, source: "system", category: "protein", filename: "原始.txt", sizeBytes: 12000 };
  const file = await downloadResource(async () => binary(12000, {
    "Content-Disposition": "attachment; filename*=UTF-8''%ZZ",
  }), system);
  assert.equal(file.size, 12000);
  assert.equal(file.name, "原始.txt");
  const plain = await downloadResource(async () => binary(4, { "Content-Disposition": 'attachment; filename="dir/data.json"' }), item);
  assert.equal(plain.name, "data.json");
});

test("原样显示下载错误，识别需要刷新列表的资料缺失和版本冲突", async () => {
  for (const [status, message] of [[404, "资料不存在！"], [409, "资料内容已发生变化，请刷新后重试！"], [500, "下载资源不可用"]]) {
    const send = async () => Response.json({ status_code: status, message }, { status });
    await assert.rejects(downloadResource(send, item), { message, status });
  }
  await assert.rejects(downloadResource(async () => Response.json({ detail: "Not Found" }, { status: 404 }), item), /接口/);
});

test("错误页、空文件和中断或字节数不符的响应不能保存为文件", async () => {
  const interrupted = new ReadableStream({ start(controller) { controller.error(new Error("broken")); } });
  for (const response of [new Response("<html>"), Response.json({ message: "失败" }), binary(0), binary(3),
    binary(4, { "Content-Length": "5" }), new Response(interrupted, { headers: { "Content-Type": "application/octet-stream" } })]) {
    await assert.rejects(downloadResource(async () => response, item));
  }
  await assert.rejects(downloadResource(async () => { throw new TypeError("offline"); }, item), /网络/);
});

test("无效资料或文件 ID 不发请求，本地文件直接使用原件", async () => {
  const noRequest = async () => assert.fail("不应访问下载 API");
  for (const bad of [{ id: 0 }, { id: "12" }, { fileId: -1 }, { fileId: undefined }]) {
    await assert.rejects(downloadResource(noRequest, { ...item, ...bad }), /ID/);
  }
  const file = new File(["abc"], "本地.txt");
  assert.equal(await downloadResource(noRequest, { id: "local", file }), file);
});

test("请求取消后，即使响应已返回也不能继续保存", async () => {
  const controller = new AbortController();
  const pending = downloadResource(async (_, init) => {
    assert.equal(init.signal, controller.signal);
    return binary(4);
  }, item, controller.signal);
  controller.abort();
  await assert.rejects(pending, { name: "AbortError" });
});
