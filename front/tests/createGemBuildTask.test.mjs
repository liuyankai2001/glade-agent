import { test } from "node:test";
import assert from "node:assert/strict";
import { createGemBuildTask } from "../src/library/createGemBuildTask.ts";
import { gemBuildFields, updateBuildFiles } from "../src/types/workspace.ts";

function resource(id, source, filename) {
  return {
    id, fileId: id + 100, source, name: "资料 " + id, filename, sizeBytes: 1024,
    category: filename.endsWith(".json") ? "gem" : "genome",
  };
}

function local(name, content) {
  return { source: "local", name, file: new File([content], name) };
}

const model = resource(1, "system", "example.json");
const reference = resource(2, "personal", "same.gbff");
const target = resource(3, "personal", "same.gbff");
const draft = { modelName: "  测试模型  ", files: { model, reference, target } };
const queued = { status_code: 201, data: { id: "task_1001", status: "queued" } };

async function capture(files) {
  const calls = [];
  const signal = new AbortController().signal;
  const id = await createGemBuildTask(async (path, init) => {
    calls.push({ path, ...init });
    return Response.json(queued, { status: 201 });
  }, { ...draft, files }, "request-1", signal);
  assert.equal(id, "task_1001");
  assert.equal(calls.length, 1);
  const [request] = calls;
  assert.equal(request.path, "/api/tasks");
  assert.equal(request.method, "POST");
  assert.equal(request.headers.get("Idempotency-Key"), "request-1");
  assert.equal(request.signal, signal);
  assert.ok(request.body instanceof FormData);
  assert.equal(request.headers.has("Content-Type"), false);
  const httpRequest = new Request("http://localhost" + request.path, request);
  assert.match(httpRequest.headers.get("Content-Type"), /^multipart\/form-data;\s*boundary=.+/i);
  return httpRequest.formData();
}

test("纯资料库也提交 multipart，只发送 payload 并引用选中时的文件版本", async () => {
  const body = await capture(draft.files);
  assert.deepEqual([...body.keys()], ["payload"]);
  assert.deepEqual(JSON.parse(body.get("payload")), {
    task_type: "gem_build", project_id: null,
    inputs: {
      model_name: "测试模型",
      reference_model: { kind: "resource", resource_id: "1", file_id: "101" },
      reference_genome: { kind: "resource", resource_id: "2", file_id: "102" },
      target_genome: { kind: "resource", resource_id: "3", file_id: "103" },
    },
  });
});

test("混合提交只附带本地文件，file_index 从零开始", async () => {
  const body = await capture({ model, reference, target: local("same.gbff", "local") });
  assert.deepEqual([...body.keys()], ["payload", "files"]);
  const { inputs } = JSON.parse(body.get("payload"));
  assert.deepEqual(inputs.reference_model, { kind: "resource", resource_id: "1", file_id: "101" });
  assert.deepEqual(inputs.reference_genome, { kind: "resource", resource_id: "2", file_id: "102" });
  assert.deepEqual(inputs.target_genome, { kind: "local", file_index: 0 });
  assert.equal(await body.get("files").text(), "local");
});

test("两个本地文件之间穿插资料库引用，文件编号仍然连续", async () => {
  const body = await capture({ model: local("example.json", "{}"), reference, target: local("same.gbff", "last") });
  const { inputs } = JSON.parse(body.get("payload"));
  assert.deepEqual(inputs.reference_model, { kind: "local", file_index: 0 });
  assert.deepEqual(inputs.reference_genome, { kind: "resource", resource_id: "2", file_id: "102" });
  assert.deepEqual(inputs.target_genome, { kind: "local", file_index: 1 });
  assert.deepEqual(body.getAll("files").map((file) => file.name), ["example.json", "same.gbff"]);
});

test("全部本地文件一次提交，保留同名文件并按角色定位", async () => {
  const body = await capture({
    target: local("same.gbff", "third"), model: local("example.json", "{}"), reference: local("same.gbff", "second"),
  });
  const { inputs } = JSON.parse(body.get("payload"));
  assert.deepEqual(inputs.reference_model, { kind: "local", file_index: 0 });
  assert.deepEqual(inputs.reference_genome, { kind: "local", file_index: 1 });
  assert.deepEqual(inputs.target_genome, { kind: "local", file_index: 2 });
  assert.deepEqual(await Promise.all(body.getAll("files").map((file) => file.text())), ["{}", "second", "third"]);
});

test("已有资料按真实文件名和大小检查，错误的替换不清空旧选择", () => {
  const [field] = gemBuildFields;
  const original = updateBuildFiles({}, field, { ...model, filename: "MODEL.JSON" }).files;
  assert.equal(original.model.fileId, 101);
  for (const invalid of [{ ...model, sizeBytes: 0 }, { ...model, filename: "wrong.txt", name: "model.json" }]) {
    const next = updateBuildFiles(original, field, invalid);
    assert.ok(next.error);
    assert.equal(next.files, original);
  }
});

test("只将确实返回排队状态和任务 ID 的响应视为提交成功", async () => {
  const submit = (response) => createGemBuildTask(async () => response, draft, "request-2");
  for (const data of [{ status: "queued" }, { id: "  ", status: "queued" }, { id: "task_1", status: "failed" }]) {
    await assert.rejects(submit(Response.json({ status_code: 201, data }, { status: 201 })), /未能确认/);
  }
  await assert.rejects(submit(new Response("<html></html>")), /未能确认/);
  await assert.rejects(submit(Response.json({ detail: "Not Found" }, { status: 404 })), /接口暂不可用/);
  await assert.rejects(submit(Response.json({ code: "SOURCE_CHANGED" }, { status: 409 })), /重新选择/);
  await assert.rejects(submit(new Response(null, { status: 413 })), /文件过大/);
  await assert.rejects(submit(Response.json({ detail: [] }, { status: 422 })), /检查模型/);
  await assert.rejects(submit(Response.json({ message: "internal path" }, { status: 500 })), /服务暂不可用/);
  await assert.rejects(createGemBuildTask(async () => { throw new TypeError("offline"); }, draft, "request-3"), /网络/);
});
