import assert from "node:assert/strict";
import { test } from "node:test";
import { createAuthClient } from "../src/authClient.ts";
import { createProject, listProjects } from "../src/workspace/projects.ts";

const row = {
  id: "9007199254740993", name: "默认项目名称",
  created_at: "2026-12-29T01:00:00Z", updated_at: "2026-12-29T09:00:00+08:00",
};
const ok = (data, status = 200) => Response.json({ status_code: status, data }, { status });
const gem = { id: 21, fileId: 101, source: "personal" };
const medium = { id: 22, fileId: 102, source: "system" };
const local = (name) => ({ name, file: new File(["{}"], name) });

test("登录后请求 30 条项目摘要，下一页原样传回游标，保留大整数 ID", async (t) => {
  const cursor = "last/page+=&";
  const paths = [];
  t.mock.method(globalThis, "fetch", async (path, init) => {
    paths.push(new URL(path, "https://example.test"));
    assert.equal(init.method, "GET");
    assert.equal(init.headers.get("Authorization"), "Bearer test-token");
    return ok(paths.length === 1 ? { items: [row], next_cursor: cursor } : { items: [], next_cursor: null });
  });
  const { apiFetch } = createAuthClient("test-token", assert.fail);
  const page = await listProjects(apiFetch);
  assert.equal(paths[0].pathname, "/api/projects");
  assert.deepEqual(Object.fromEntries(paths[0].searchParams), { limit: "30" });
  assert.equal(page.items[0].id, row.id);
  assert.equal(page.items[0].updatedAt, row.updated_at);
  assert.deepEqual(await listProjects(apiFetch, page.nextCursor), { items: [], nextCursor: null });
  assert.deepEqual(Object.fromEntries(paths[1].searchParams), { limit: "30", cursor });
});

test("创建项目只提交各自选中的来源，覆盖四种组合，空白名称交给后端", async () => {
  for (const g of [gem, local("model.json")]) {
    for (const m of [medium, local("medium.json")]) {
      let sent;
      const created = await createProject(async (path, init) => {
        sent = { path, ...init };
        return ok(row, 201);
      }, "   ", { gem: g, medium: m });
      assert.equal(created.id, row.id);
      assert.equal(created.name, row.name);
      assert.equal(sent.path, "/api/projects");
      assert.equal(sent.method, "POST");
      assert.ok(sent.body instanceof FormData);
      assert.deepEqual(Object.fromEntries(sent.body), {
        ...(g.file ? { gem_file: g.file } : { gem_resource_id: "21", gem_file_id: "101" }),
        ...(m.file ? { medium_file: m.file } : { medium_resource_id: "22", medium_file_id: "102" }),
      });
    }
  }
});

test("提交项目名称时去除首尾空白，自动附带认证和 multipart 边界", async (t) => {
  let submitted;
  t.mock.method(globalThis, "fetch", async (path, init) => {
    submitted = new Request(new URL(path, "https://example.test"), init);
    return ok({ ...row, name: "我的项目" }, 201);
  });
  const { apiFetch } = createAuthClient("test-token", assert.fail);
  await createProject(apiFetch, "  我的项目  ", { gem, medium });
  assert.equal(submitted.headers.get("Authorization"), "Bearer test-token");
  assert.match(submitted.headers.get("Content-Type"), /^multipart\/form-data; boundary=/);
  assert.equal((await submitted.formData()).get("name"), "我的项目");
});

test("资料变更和参数异常保留错误提示，未确认的创建请求不自动重发", async () => {
  for (const status of [404, 409, 422]) {
    const fail = async () => Response.json({ detail: "请重新选择" }, { status });
    await assert.rejects(createProject(fail, "", { gem, medium }), /请重新选择/);
  }
  let count = 0;
  const fail = async () => { count++; throw new TypeError("offline"); };
  await assert.rejects(createProject(fail, "", { gem, medium }), /避免重复创建/);
  assert.equal(count, 1);
  await assert.rejects(createProject(async () => ok(null, 201), "", { gem, medium }), /避免重复创建/);
  await assert.rejects(listProjects(async () => ok({ items: null })), /响应异常/);
});
