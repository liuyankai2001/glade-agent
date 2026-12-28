import { test } from "node:test";
import assert from "node:assert/strict";
import { duration, getTask, isActive, listTasks, taskLabels, taskUrl } from "../src/tasks/tasks.ts";

const task = {
  id: "9007199254740993", title: "GEM 模型构建", task_type: "gem_build",
  source: "manual", status: "queued", created_at: "2026-12-21T12:00:00Z", started_at: null, finished_at: null,
};
const ok = (data) => Response.json({ status_code: 200, message: "查询成功", data });

test("任务列表按页读取，保留字符串 ID，当前用户由登录凭证确定", async () => {
  const signal = new AbortController().signal;
  const page = await listTasks(async (url, init) => {
    assert.equal(url, "/api/tasks?page=2&page_size=30");
    assert.equal(init.signal, signal);
    assert.equal(init.cache, "no-store");
    return ok({ items: [task], page: 2, page_size: 30, total: 31 });
  }, 2, signal);
  assert.equal(page.items[0].id, task.id);
  assert.equal(taskUrl(task.id, 2), "/tasks/9007199254740993?page=2");
  assert.equal(taskUrl(), "/tasks");
});

test("只有排队中和执行中需要自动更新", () => {
  const statuses = Object.keys(taskLabels);
  assert.deepEqual(statuses, ["queued", "running", "succeeded", "failed", "cancelled"]);
  assert.deepEqual(statuses.filter((status) => isActive({ status })), ["queued", "running"]);
});

test("运行用时不含排队时间，结束后保持不变", () => {
  const now = Date.parse("2026-12-21T12:03:04Z");
  const running = { ...task, status: "running", started_at: "2026-12-21T12:02:00Z" };
  assert.equal(duration(task, now), "—");
  assert.equal(duration(running, now), "1 分 4 秒");
  assert.equal(duration({ ...running, status: "failed", finished_at: "2026-12-21T12:02:08Z" }, now), "8 秒");
});

test("详情只请求所选任务，拒绝将其他任务的响应显示在当前抽屉", async () => {
  const detail = { ...task, model_name: "测试模型", error_message: null, artifacts: [] };
  const result = await getTask(async (path) => {
    assert.equal(path, "/api/tasks/" + task.id);
    return ok(detail);
  }, task.id);
  assert.equal(result.model_name, detail.model_name);
  await assert.rejects(getTask(async () => ok(detail), "2"), /数据格式/);
});

test("区分空列表、未接入、无权访问以及请求失败", async () => {
  const empty = { items: [], page: 1, page_size: 30, total: 0 };
  assert.deepEqual(await listTasks(async () => ok(empty), 1), empty);
  await assert.rejects(listTasks(async () => new Response(null, { status: 405 }), 1), /尚未接入/);
  await assert.rejects(getTask(async () => Response.json({ code: "NOT_FOUND" }, { status: 404 }), "5"), /无权/);
  await assert.rejects(listTasks(async () => { throw new TypeError("network"); }, 1), /网络/);
  await assert.rejects(listTasks(async () => ok({ ...empty, items: [{ ...task, status: "other" }] }), 1), /格式/);
  await assert.rejects(listTasks(async () => ok(empty), 2), /格式/);
});
