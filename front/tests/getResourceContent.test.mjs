import assert from "node:assert/strict";
import { test } from "node:test";
import { createAuthClient } from "../src/authClient.ts";
import { getResourceContent } from "../src/library/getResourceContent.ts";

const item = { id: 12, fileId: 36, sizeBytes: 10240, source: "personal", category: "protein" };
const success = (content) => Response.json({ status_code: 200, message: "获取成功", content });

test("按资料和文件 ID 获取正文，使用当前登录凭证并保留原文", async (t) => {
  const content = "  第一行\n<example> & 第二行\r\n";
  let request;
  t.mock.method(globalThis, "fetch", async (path, init) => {
    request = new Request(new URL(path, "https://example.test"), init);
    return success(content);
  });
  const { apiFetch } = createAuthClient("test-token", assert.fail);
  for (const source of ["personal", "system"]) {
    assert.equal(await getResourceContent(apiFetch, { ...item, source }), content);
    assert.equal(request.url, "https://example.test/api/resources/12/content?file_id=36");
    assert.equal(request.method, "GET");
    assert.equal(request.headers.get("Authorization"), "Bearer test-token");
    assert.equal(request.cache, "no-store");
  }
});

test("10 KB 可以预览，超过限制不请求正文，本地文件仍从浏览器读取", async () => {
  const text = "x".repeat(10240);
  assert.equal(await getResourceContent(async () => success(text), item), text);
  const noFetch = assert.fail;
  await assert.rejects(getResourceContent(noFetch, { ...item, sizeBytes: 10241 }), /10241.*10 KB/);
  const file = new File(["本地\n正文"], "local.txt");
  assert.equal(await getResourceContent(noFetch, { file }), "本地\n正文");
});

test("预览失败保留服务端提示和状态，不把错误响应当成正文", async () => {
  for (const status of [404, 409, 422, 500]) {
    const message = "获取失败 " + status;
    const fetch = async () => Response.json({ status_code: status, message }, { status });
    await assert.rejects(getResourceContent(fetch, item), { message, status });
  }
  await assert.rejects(getResourceContent(async () => { throw new TypeError("fetch failed"); }, item), /网络/);
  await assert.rejects(getResourceContent(async () => new Response("<html></html>"), item));
  await assert.rejects(getResourceContent(async () => success(null), item));
  await assert.rejects(getResourceContent(async () => success("abc\u0000"), item));
  await assert.rejects(getResourceContent(async () => success("abc\u0001"), item));
  await assert.rejects(getResourceContent(async () => success("内容".repeat(2000)), item), /10 KB/);
});

test("关闭详情时可取消正文请求，迟到的响应也不会被使用", async () => {
  const controller = new AbortController();
  const late = Promise.withResolvers();
  let signal;
  const pending = getResourceContent((_, init) => {
    signal = init.signal;
    return late.promise;
  }, item, controller.signal);
  controller.abort();
  late.resolve(success("旧内容"));
  await assert.rejects(pending, { name: "AbortError" });
  assert.equal(signal.aborted, true);
});
