import assert from "node:assert/strict";
import { test } from "node:test";
import { createAuthClient } from "../src/authClient.ts";
import { listResources, mergeResourcePage } from "../src/library/listResources.ts";

const query = { source: "personal", category: "gem", sort: "updated_desc", page: 1 };
const row = {
  id: 21, file_id: 31, source: "personal", category: "gem", name: "资料 A", note: "来源说明\n第二行",
  filename: "a.json", size_bytes: 2048, updated_at: "2026-12-17T08:30:00Z",
};
const response = (overrides = {}) => Response.json({
  status_code: 200, message: "获取成功！",
  data: { items: [row], total: 1, scope_total: 1, page: 1, page_size: 30, ...overrides },
});

test("资料列表使用登录凭证、页码和每页数量，保留搜索词中的特殊字符", async (t) => {
  let request;
  t.mock.method(globalThis, "fetch", async (path, init) => {
    request = new Request(new URL(path, "https://example.test"), init);
    return response({ page: 2, total: 31, scope_total: 90 });
  });
  const { apiFetch } = createAuthClient("test-token", assert.fail);
  const page = await listResources(apiFetch, { ...query, page: 2, q: "  示例 & +%_  ", sort: "name_asc" });
  const url = new URL(request.url);
  assert.equal(request.method, "GET");
  assert.equal(request.headers.get("Authorization"), "Bearer test-token");
  assert.equal(url.pathname, "/api/resources/list/resources");
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    source: "personal", category: "gem", sort: "name_asc", q: "示例 & +%_", page: "2", page_size: "30",
  });
  assert.deepEqual(page, {
    items: [{
      id: 21, fileId: 31, source: "personal", category: "gem", name: "资料 A", note: row.note,
      filename: "a.json", sizeBytes: 2048, updatedAt: Date.parse(row.updated_at),
    }],
    total: 31, scopeTotal: 90, page: 2, pageSize: 30,
  });
});

test("系统库不传空关键词，名称为空时用文件名展示，列表不伪造文件正文", async () => {
  const system = { ...row, source: "system", category: "medium", name: null, note: null };
  const result = await listResources(async (path) => {
    const url = new URL(path, "https://example.test");
    assert.equal(url.searchParams.has("q"), false);
    assert.equal(url.searchParams.get("source"), "system");
    assert.equal(url.searchParams.get("category"), "medium");
    assert.equal(url.searchParams.get("sort"), "updated_asc");
    return response({ items: [system] });
  }, { ...query, source: "system", category: "medium", q: "  ", sort: "updated_asc" });
  assert.equal(result.items[0].name, system.filename);
  assert.equal(result.items[0].note, null);
  assert.equal("file" in result.items[0], false);
});

test("加载更多按资料 ID 去重并保留同名资料，重新获取第一页清空旧结果", async () => {
  const first = await listResources(async () => response({ total: 32, scope_total: 32 }), query);
  const next = await listResources(async () => response({
    items: [row, { ...row, id: 22 }], page: 2, total: 32, scope_total: 32,
  }), { ...query, page: 2 });
  const all = mergeResourcePage(first, next);
  assert.deepEqual(all.items.map((item) => item.id), [21, 22]);
  assert.equal(all.page, 2);
  const empty = await listResources(async () => response({ items: [], total: 0, scope_total: 32 }), query);
  assert.deepEqual(mergeResourcePage(all, empty), empty);
});

test("错误响应和无效摘要不能被展示为空库或其他分类的数据", async () => {
  const list = (res) => listResources(async () => res, query);
  await assert.rejects(list(Response.json({ message: "查询失败" }, { status: 500 })), /查询失败/);
  await assert.rejects(list(new Response("<html></html>")));
  await assert.rejects(list(response({ items: [{ ...row, updated_at: "invalid" }] })));
  await assert.rejects(list(response({ items: [{ ...row, source: "system" }] })));
  await assert.rejects(list(response({ items: [{ ...row, category: "medium" }] })));
  await assert.rejects(list(response({ page: 2 })));
  await assert.rejects(listResources(async () => { throw new TypeError("fetch failed"); }, query), /网络/);
});

test("切换分类时可以取消仍在等待的请求", async () => {
  const controller = new AbortController();
  const pending = listResources((_, { signal }) => new Promise((_, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason), { once: true });
  }), query, controller.signal);
  controller.abort();
  await assert.rejects(pending, { name: "AbortError" });
});
