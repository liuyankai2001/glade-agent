import assert from "node:assert/strict";
import { test } from "node:test";
import { createAuthClient } from "../src/authClient.ts";
import { changeProjectFile, createProject, deleteProject, getProject, listProjects, renameProject } from "../src/workspace/projects.ts";

const row = {
  id: "9007199254740993", name: "默认项目名称",
  created_at: "2026-12-29T01:00:00Z", updated_at: "2026-12-29T09:00:00+08:00",
};
const ok = (data, status = 200) => Response.json({ status_code: status, data }, { status });
const gem = { id: 21, fileId: 101, source: "personal" };
const medium = { id: 22, fileId: 102, source: "system" };
const local = (name) => ({ name, file: new File(["{}"], name) });
const detail = {
  ...row,
  gem: { file_id: 101, name: "模型", filename: "a.json", size_bytes: 1011 },
  medium: { file_id: 102, name: "培养基", filename: "b.json", size_bytes: 520 },
};

test("按项目 ID 发送带登录凭据的 DELETE，204 空响应无需解析 JSON", async (t) => {
  const response = new Response(null, { status: 204 });
  const json = t.mock.method(response, "json");
  const send = t.mock.method(globalThis, "fetch", async (path, init) => {
    assert.equal(path, "/api/projects/" + row.id);
    assert.equal(init.method, "DELETE");
    assert.equal(init.headers.get("Authorization"), "Bearer test-token");
    assert.equal(init.body, undefined);
    return response;
  });
  const { apiFetch } = createAuthClient("test-token", assert.fail);
  await deleteProject(apiFetch, row.id);
  assert.equal(send.mock.callCount(), 1);
  assert.equal(json.mock.callCount(), 0);
});

test("删除失败、非 204 成功响应及离开页面后返回的结果都不触发删除成功", async () => {
  const remove = (fetch) => deleteProject(fetch, row.id);
  await assert.rejects(remove(async () => Response.json({ message: "项目不存在或无权访问" }, { status: 404 })), /无权访问/);
  await assert.rejects(remove(async () => new Response(null, { status: 500 })), /删除项目失败/);
  await assert.rejects(remove(async () => ok(row)), /未能确认删除/);
  await assert.rejects(remove(async () => { throw new TypeError("offline"); }), /无法删除项目/);
  const controller = new AbortController();
  await assert.rejects(deleteProject(async (_, init) => {
    assert.equal(init.signal, controller.signal);
    controller.abort();
    return new Response(null, { status: 204 });
  }, row.id, controller.signal), { name: "AbortError" });
});

test("更换个人模型或系统培养基时仅发送两个 ID，使用 PUT 返回的完整详情", async (t) => {
  const sent = [];
  t.mock.method(globalThis, "fetch", async (path, init) => {
    sent.push(new Request(new URL(path, "https://example.test"), init));
    return ok(detail);
  });
  const { apiFetch } = createAuthClient("test-token", assert.fail);
  for (const [slot, item] of [["gem", gem], ["medium", medium]]) {
    const result = await changeProjectFile(apiFetch, row.id, slot, item);
    const request = sent.at(-1);
    assert.equal(request.method, "PUT");
    assert.equal(request.url, "https://example.test/api/projects/" + row.id + "/files/" + slot);
    assert.equal(request.headers.get("Authorization"), "Bearer test-token");
    assert.match(request.headers.get("Content-Type"), /^multipart\/form-data; boundary=/);
    assert.deepEqual(Object.fromEntries(await request.formData()), {
      resource_id: String(item.id), file_id: String(item.fileId),
    });
    assert.deepEqual(result, await getProject(async () => ok(detail), row.id));
  }
  assert.equal(sent.length, 2);
});

test("更换本地文件仅发送 file 字段，保存后使用服务端分配的文件 ID", async () => {
  for (const slot of ["gem", "medium"]) {
    const picked = local("新文件.json");
    let sent;
    const result = await changeProjectFile(async (path, init) => {
      sent = { path, body: init.body };
      return ok({ ...detail, [slot]: { ...detail[slot], file_id: 404, filename: picked.name } });
    }, row.id, slot, picked);
    assert.equal(sent.path, "/api/projects/" + row.id + "/files/" + slot);
    assert.deepEqual([...sent.body.keys()], ["file"]);
    assert.equal(sent.body.get("file"), picked.file);
    assert.equal(result.files[slot].fileId, 404);
    assert.equal(result.files[slot].filename, picked.name);
  }
});

test("更换失败、响应不完整或请求已取消时不能更新项目资料", async () => {
  const send = (fetch, signal) => changeProjectFile(fetch, row.id, "gem", gem, signal);
  for (const [status, data, reason] of [
    [404, { message: "项目不存在或无权访问" }, /无权访问/],
    [409, { detail: "资料已更换，请重新选择" }, /重新选择/],
    [413, {}, /过大/],
    [422, { detail: [] }, /文件及其来源/],
    [500, {}, /更换项目资料失败/],
  ]) {
    await assert.rejects(send(async () => Response.json(data, { status })), reason);
  }
  await assert.rejects(send(async () => ok({ ...detail, id: "other" })), /响应异常/);
  await assert.rejects(send(async () => ok({ ...detail, gem: null })), /响应异常/);
  await assert.rejects(send(async () => { throw new TypeError("offline"); }), /无法更换项目资料/);
  const controller = new AbortController();
  await assert.rejects(send(async (_, init) => {
    assert.equal(init.signal, controller.signal);
    controller.abort();
    return ok(detail);
  }, controller.signal), { name: "AbortError" });
});

test("重命名按项目 ID 发送 PATCH，只提交去掉首尾空白的名称，使用服务端摘要", async (t) => {
  let request;
  const updated = { ...row, name: "项目 A", updated_at: "2026-12-30T05:20:00Z" };
  t.mock.method(globalThis, "fetch", async (path, init) => {
    request = new Request(new URL(path, "https://example.test"), init);
    return ok(updated);
  });
  const { apiFetch } = createAuthClient("test-token", assert.fail);
  const result = await renameProject(apiFetch, row.id, "  项目 A  ");
  assert.equal(request.method, "PATCH");
  assert.equal(request.url, "https://example.test/api/projects/" + row.id);
  assert.equal(request.headers.get("Authorization"), "Bearer test-token");
  assert.equal(request.headers.get("Content-Type"), "application/json");
  assert.deepEqual(await request.json(), { name: "项目 A" });
  assert.deepEqual(result, { id: row.id, name: updated.name, createdAt: row.created_at, updatedAt: updated.updated_at });
});

test("重命名失败时显示对应原因，不接受错误项目的响应", async () => {
  const rename = (apiFetch) => renameProject(apiFetch, row.id, "新名称");
  await assert.rejects(rename(async () => Response.json({ message: "项目不存在或无权访问" }, { status: 404 })), /无权访问/);
  await assert.rejects(rename(async () => Response.json({ detail: [] }, { status: 422 })), /40 个字符/);
  await assert.rejects(rename(async () => { throw new TypeError("offline"); }), /无法修改项目名称/);
  await assert.rejects(rename(async () => ok({ ...row, id: "2" })), /未能确认项目名称/);
});

test("离开页面后，已取消的重命名请求不会更新项目", async () => {
  const controller = new AbortController();
  const pending = renameProject(async (_, init) => {
    assert.equal(init.signal, controller.signal);
    controller.abort();
    return ok(row);
  }, row.id, "新名称", controller.signal);
  await assert.rejects(pending, { name: "AbortError" });
});

test("按项目 ID 获取两份文件摘要，不依赖原资料库记录", async (t) => {
  let request;
  t.mock.method(globalThis, "fetch", async (path, init) => {
    request = new Request(new URL(path, "https://example.test"), init);
    return ok(detail);
  });
  const { apiFetch } = createAuthClient("test-token", assert.fail);
  const project = await getProject(apiFetch, row.id);
  assert.equal(request.method, "GET");
  assert.equal(request.url, "https://example.test/api/projects/" + row.id);
  assert.equal(request.headers.get("Authorization"), "Bearer test-token");
  assert.deepEqual(project, {
    id: row.id, name: row.name, createdAt: row.created_at, updatedAt: row.updated_at,
    files: {
      gem: { kind: "project_file", fileId: 101, name: "模型", filename: "a.json", sizeBytes: 1011 },
      medium: { kind: "project_file", fileId: 102, name: "培养基", filename: "b.json", sizeBytes: 520 },
    },
  });
});

test("详情不接受其他项目、缺失文件或无效的文件 ID，保留后端错误消息", async () => {
  for (const response of [
    { ...detail, id: "2" }, { ...detail, medium: null },
    { ...detail, gem: { ...detail.gem, file_id: 0 } },
  ]) {
    await assert.rejects(getProject(async () => ok(response), row.id), /项目详情响应异常/);
  }
  const missing = async () => Response.json({ code: "NOT_FOUND", message: "项目不存在或无权访问" }, { status: 404 });
  await assert.rejects(getProject(missing, row.id), /项目不存在或无权访问/);
  await assert.rejects(getProject(async () => { throw new TypeError("offline"); }, row.id), /无法加载项目详情/);
});

test("切换项目取消详情请求后丢弃迟到的响应", async () => {
  const controller = new AbortController();
  const pending = getProject(async (_, init) => {
    assert.equal(init.signal, controller.signal);
    controller.abort();
    return ok(detail);
  }, row.id, controller.signal);
  await assert.rejects(pending, { name: "AbortError" });
});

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
