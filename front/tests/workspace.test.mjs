import { test } from "node:test";
import assert from "node:assert/strict";
import { activeProject, draftKey, initialState, listedProjects, workspaceReducer } from "../src/workspace/workspaceState.ts";
import {
  acceptsText, categories, categoryPath, gemBuildFields, libraryItems, personalCopy, resourceOrigin,
  snapshot, updateBuildFiles,
} from "../src/types/workspace.ts";
import { systemResources } from "../src/library/systemResources.ts";

function attachment(name, content = name) {
  return { name, file: new File([content], name) };
}

function summary(id, name = "同名项目") {
  return { id, name, createdAt: "2026-12-29T01:00:00Z" };
}

function create(id, source = attachment("first.txt")) {
  return {
    type: "create", project: summary(id),
    files: { gem: snapshot(source), medium: attachment("second.txt") },
  };
}

function projectFile(fileId, name) {
  return { kind: "project_file", fileId, name, filename: name, sizeBytes: 42 };
}

function replaceGem(state, filename) {
  const { id, name, files } = activeProject(state);
  return workspaceReducer(state, {
    type: "change-file",
    detail: {
      ...summary(id, name),
      files: { gem: projectFile(103, filename), medium: projectFile(files.medium.fileId ?? 102, files.medium.name) },
    },
  });
}

function draft(text, attachments = []) {
  return { type: "draft", draft: { text, attachments } };
}

function reduce(...actions) {
  return actions.reduce(workspaceReducer, initialState);
}

test("点击 GLADE 返回欢迎页，再打开项目时恢复会话和未发送草稿", () => {
  const state = reduce(
    create("a"), draft("原会话"), { type: "send", id: "c1" }, draft("保留这份草稿"),
    { type: "home" },
  );
  assert.equal(state.activeProject, null);
  assert.deepEqual(state.projectIds, ["a"]);
  const opened = workspaceReducer(state, { type: "open", projectId: "a" });
  assert.equal(activeProject(opened).activeConversation, "c1");
  assert.equal(opened.drafts[draftKey(activeProject(opened))].text, "保留这份草稿");
});

test("删除项目清除其会话和全部草稿，保留同名项目及其当前会话", () => {
  const state = reduce(
    create("1"), draft("项目一"), { type: "send", id: "c1" }, draft("会话草稿"),
    { type: "open", projectId: "1", conversationId: null }, draft("新会话草稿"),
    create("10"), draft("当前会话"), { type: "send", id: "c2" }, draft("保留的草稿"),
  );
  const next = workspaceReducer(state, { type: "delete-project", id: "1" });
  assert.deepEqual(listedProjects(next).map((p) => p.id), ["10"]);
  assert.equal(next.projectsById.has("1"), false);
  assert.equal(activeProject(next), activeProject(state));
  assert.deepEqual(next.drafts, { "10/c2": state.drafts["10/c2"] });
  assert.equal(workspaceReducer(next, { type: "open", projectId: "1" }), next);
  assert.equal(state.projectsById.size, 2);
});

test("删除当前项目回到欢迎页，迟到的详情不能恢复已删除项目", () => {
  const state = reduce(create("a"), create("b"), draft("草稿"), { type: "delete-project", id: "b" });
  assert.equal(state.activeProject, null);
  assert.deepEqual(state.projectIds, ["a"]);
  assert.deepEqual(state.drafts, {});
  assert.equal(workspaceReducer(state, { type: "project-detail", detail: summary("b") }), state);
  const empty = workspaceReducer(state, { type: "delete-project", id: "a" });
  assert.deepEqual(listedProjects(empty), []);
});

test("重命名其他项目保留列表顺序、当前项目、会话、文件与草稿", () => {
  const state = reduce(
    create("a"), draft("A 的会话"), { type: "send", id: "c1" }, draft("草稿 A"),
    create("b"), draft("B 的草稿"),
  );
  const previous = state.projectsById.get("a");
  const project = summary("a", "改名后");
  const next = workspaceReducer(state, { type: "rename", project });
  assert.deepEqual(next.projectIds, ["b", "a"]);
  assert.deepEqual(listedProjects(next).map((item) => item.name), ["同名项目", "改名后"]);
  assert.equal(activeProject(next), activeProject(state));
  const renamed = next.projectsById.get("a");
  assert.equal(renamed.files, previous.files);
  assert.equal(renamed.conversations, previous.conversations);
  assert.equal(renamed.activeConversation, "c1");
  assert.equal(next.drafts[draftKey(renamed)].text, "草稿 A");
  assert.equal(next.drafts[draftKey(activeProject(next))].text, "B 的草稿");
  assert.equal(previous.name, "同名项目");
});

test("新建项目排在最前，向旧项目发送消息只调整会话顺序", () => {
  const state = reduce(
    create("9"), draft("会话一"), { type: "send", id: "c1" },
    { type: "open", projectId: "9", conversationId: null }, draft("会话二"), { type: "send", id: "c2" },
    create("10"), { type: "open", projectId: "9", conversationId: "c1" },
    draft("继续会话一"), { type: "send", id: "m3" },
  );
  assert.deepEqual(state.projectIds, ["10", "9"]);
  assert.deepEqual(activeProject(state).conversations.map((chat) => chat.id), ["c1", "c2"]);
});

test("提交原名不改变项目顺序，允许不同项目重名", () => {
  const state = reduce({ type: "project-page", append: false, items: [summary("a", "重名"), summary("b")] });
  const unchanged = workspaceReducer(state, { type: "rename", project: summary("b") });
  assert.deepEqual(unchanged.projectIds, ["a", "b"]);
  const renamed = workspaceReducer(unchanged, { type: "rename", project: summary("b", "重名") });
  assert.deepEqual(renamed.projectIds, ["a", "b"]);
  assert.deepEqual(listedProjects(renamed).map((item) => item.name), ["重名", "重名"]);
  assert.equal(renamed.activeProject, null);
});

test("迟到的详情可以补全文件，但不能覆盖最新的项目名称", () => {
  const previous = summary("a", "旧名称");
  const renamed = { ...previous, name: "新名称" };
  const file = { kind: "project_file", fileId: 11, name: "模型", filename: "a.json", sizeBytes: 23 };
  const files = { gem: file, medium: { ...file, fileId: 12 } };
  const state = reduce(
    { type: "project-page", append: false, items: [previous] }, { type: "open", projectId: "a" },
    { type: "rename", project: renamed }, { type: "project-detail", detail: { ...previous, files } },
  );
  assert.equal(activeProject(state).name, renamed.name);
  assert.equal(activeProject(state).files, files);
  assert.equal(activeProject(state).detailLoaded, true);
});

test("空白工作区没有示例记录，新建会话在首条有效消息后入列", () => {
  const state = reduce(create("a"), draft("   "), { type: "send", id: "skip" });
  assert.equal(activeProject(state).conversations.length, 0);
  const first = workspaceReducer(state, draft("  为周会做准备\n下一行"));
  const next = workspaceReducer(first, { type: "send", id: "c1" });
  const chat = activeProject(next).conversations[0];
  assert.equal(chat.title, "为周会做准备");
  assert.equal(chat.messages[0].text, "为周会做准备\n下一行");
  assert.deepEqual(next.drafts, {});
  assert.equal(listedProjects(initialState).length, 0);
  assert.equal(initialState.resources.length, 0);
});

test("同名项目各自保留当前会话和未发送草稿，不能跨项目打开会话", () => {
  const state = reduce(
    create("a"), draft("开场"), { type: "send", id: "c1" }, draft("会话草稿"),
    { type: "open", projectId: "a", conversationId: null }, draft("新会话草稿"),
    { type: "open", projectId: "a", conversationId: "c1" },
    create("b"), draft("另一个项目"), { type: "send", id: "c2" }, draft("项目 B 草稿"),
    { type: "open", projectId: "a" },
  );
  assert.equal(activeProject(state).activeConversation, "c1");
  assert.equal(state.drafts[draftKey(activeProject(state))].text, "会话草稿");
  const blank = workspaceReducer(state, { type: "open", projectId: "a", conversationId: null });
  assert.equal(blank.drafts[draftKey(activeProject(blank))].text, "新会话草稿");
  const b = workspaceReducer(state, { type: "open", projectId: "b" });
  assert.equal(b.drafts[draftKey(activeProject(b))].text, "项目 B 草稿");
  assert.equal(workspaceReducer(b, { type: "open", projectId: "b", conversationId: "c1" }), b);
});

test("只有附件也可创建会话，后续消息追加到原会话", () => {
  const item = attachment("会议记录.txt");
  const state = reduce(
    create("a"), draft("", [item]), { type: "send", id: "m1" },
    draft("补充说明"), { type: "send", id: "m2" },
  );
  const { conversations } = activeProject(state);
  assert.equal(conversations.length, 1);
  assert.equal(conversations[0].title, item.name);
  assert.equal(conversations[0].messages.length, 2);
  assert.deepEqual(conversations[0].messages[0].attachments, [item]);
});

test("替换和删除资料不影响项目副本，也不误删同名记录", async () => {
  const source = { ...attachment("original.txt", "first"), id: "r1", category: "gem", updatedAt: 1, note: "", pasted: false };
  const other = { ...source, id: "r2" };
  const state = reduce(
    { type: "save-resource", resource: source }, { type: "save-resource", resource: other },
    create("a", source), create("b", source),
    { type: "save-resource", resource: { ...source, ...attachment("new.txt") } },
    { type: "delete-resource", id: source.id },
  );
  assert.deepEqual(state.resources, [other]);
  assert.equal(await activeProject(state).files.gem.file.text(), "first");
  const updated = replaceGem(state, "second-copy.txt");
  assert.equal(activeProject(updated).files.gem.name, "second-copy.txt");
  assert.equal(activeProject(updated).files.medium.name, activeProject(state).files.medium.name);
  assert.equal(listedProjects(updated).find((p) => p.id === "a").files.gem.name, "original.txt");
});

function systemItem(id, category) {
  return Object.freeze({
    ...attachment("同名文件.txt", id), id, category, updatedAt: 1, note: "系统资料说明", pasted: false,
  });
}

test("未接入系统资料服务时返回空库，不混入个人资料", () => {
  const personal = [personalCopy(systemItem("a", "genome"))];
  const libraries = { personal, system: systemResources };
  assert.deepEqual(libraryItems(libraries, "system"), []);
  assert.deepEqual(libraryItems(libraries, "system", "genome"), []);
  assert.deepEqual(libraryItems(libraries, "personal"), personal);
});

test("质粒组件库有三个独立分类，终止子仍属于 Parts 库", () => {
  const labels = { replication: "复制模块库", resistance: "抗性模块库", gap: "间隔区段" };
  for (const [key, label] of Object.entries(labels)) {
    assert.equal(categories[key], label);
    assert.equal(categoryPath(key), "质粒组件库 / " + label);
  }
  assert.equal(categoryPath("terminator"), "Parts 库 / 终止子");
  assert.equal(categoryPath("protein"), "蛋白质序列");
});

test("质粒组件和 Parts 一样支持粘贴序列，普通文件分类保持仅上传", () => {
  for (const key of ["protein", "promoter", "terminator", "rbs", "replication", "resistance", "gap"]) {
    assert.equal(acceptsText(key), true, key);
  }
  for (const key of ["gem", "medium", "genome"]) {
    assert.equal(acceptsText(key), false, key);
  }
});

test("系统和个人资料可按质粒组件分类分别筛选，同名文件不会混入其他分类", () => {
  const system = ["replication", "resistance", "gap", "terminator"].map((key) => systemItem(key, key));
  const personal = system.map(personalCopy);
  const libraries = { system, personal };
  for (const [index, item] of system.entries()) {
    assert.deepEqual(libraryItems(libraries, "system", item.category), [item]);
    assert.deepEqual(libraryItems(libraries, "personal", item.category), [personal[index]]);
  }
});

test("构建选库只显示分类、扩展名和大小都符合要求的文件，不改变普通选择器", () => {
  const model = { ...systemItem("model", "gem"), ...attachment("example.JSON") };
  const genome = { ...systemItem("genome", "genome"), ...attachment("sample.GbFf") };
  const other = { ...model, id: "other", ...attachment("example.json.txt") };
  const blank = { ...model, id: "empty", ...attachment("empty.json", "") };
  const wrongCategory = { ...genome, id: "wrong", category: "gem" };
  const libraries = { personal: [model, other, blank, wrongCategory], system: [genome] };
  const [first, second, third] = gemBuildFields;
  assert.deepEqual(libraryItems(libraries, "personal", first.category, first.extension), [model]);
  assert.deepEqual(libraryItems(libraries, "personal", "gem"), libraries.personal);
  for (const field of [second, third]) {
    assert.deepEqual(libraryItems(libraries, "system", field.category, field.extension), [genome]);
    assert.deepEqual(libraryItems(libraries, "personal", field.category, field.extension), []);
  }
});

test("构建表单混合选用三个来源，替换或移除只影响对应行", () => {
  const [model, reference, target] = gemBuildFields;
  const first = { ...attachment("model.json"), source: "personal" };
  const second = { ...attachment("same.gbff", "a"), source: "system" };
  const third = { ...attachment("same.gbff", "b"), source: "local" };
  let files = updateBuildFiles({}, model, first).files;
  files = updateBuildFiles(files, reference, second).files;
  files = updateBuildFiles(files, target, third).files;
  assert.deepEqual(files, { model: first, reference: second, target: third });
  const replaced = updateBuildFiles(files, target, second);
  assert.equal(replaced.error, "");
  assert.equal(replaced.files.target, second);
  assert.equal(files.target, third);
  assert.deepEqual(updateBuildFiles(files, reference).files, { model: first, target: third });
});

test("更换构建文件失败时保留全部原选择", () => {
  const [model, reference] = gemBuildFields;
  const files = { model: { ...attachment("original.json"), source: "system" } };
  for (const [field, file, pattern] of [
    [model, attachment("invalid.gbff"), /\.json/],
    [reference, attachment("invalid.json"), /\.gbff/],
    [model, attachment("empty.json", ""), /文件为空/],
  ]) {
    const result = updateBuildFiles(files, field, { ...file, source: "local" });
    assert.match(result.error, pattern);
    assert.equal(result.files, files);
  }
});

test("模型来源区分本地、系统原件、系统副本和工具生成，改名不影响来源", () => {
  const item = systemItem("source", "gem");
  const copy = personalCopy(item);
  assert.equal(resourceOrigin(item, "system"), "系统预置");
  assert.equal(resourceOrigin({ ...copy, name: "新名称" }, "personal"), "系统复制");
  assert.equal(resourceOrigin(item, "personal"), "本地上传");
  assert.equal(resourceOrigin({ ...item, origin: "generated" }, "personal"), "工具生成");
});

test("两个来源按相同的分类筛选，未指定分类时可选用整个来源的附件", () => {
  const system = Object.freeze([systemItem("a", "gem"), systemItem("b", "medium"), systemItem("c", "protein")]);
  const personal = [personalCopy(system[0])];
  const libraries = { system, personal };
  assert.deepEqual(libraryItems(libraries, "system", "gem"), [system[0]]);
  assert.deepEqual(libraryItems(libraries, "system", "medium"), [system[1]]);
  assert.deepEqual(libraryItems(libraries, "personal", "medium"), []);
  assert.deepEqual(libraryItems(libraries, "personal", "gem"), personal);
  assert.deepEqual(libraryItems(libraries, "system"), system);
});

test("直接选用系统资料不创建个人记录，项目和会话仅保留文件快照", async () => {
  const system = [systemItem("model", "gem"), systemItem("document", "genome")];
  const libraries = { system, personal: [] };
  const [source] = libraryItems(libraries, "system", "gem");
  const state = reduce(
    create("a", source), draft("附件", [snapshot(system[1])]), { type: "send", id: "m1" },
  );
  const project = activeProject(state);
  assert.deepEqual(state.resources, []);
  assert.deepEqual(project.files.gem, snapshot(source));
  assert.equal(await project.files.gem.file.text(), "model");
  assert.deepEqual(project.conversations[0].messages[0].attachments, [snapshot(system[1])]);
  const changed = replaceGem(state, "替换.txt");
  assert.equal(activeProject(changed).files.medium.name, project.files.medium.name);
  assert.equal(await source.file.text(), "model");
});

test("新建项目直接引用个人模型和系统培养基，换成本地文件不影响原附件", () => {
  const gem = {
    id: 21, fileId: 101, source: "personal", category: "gem", name: "我的模型",
    filename: "model.json", sizeBytes: 500, updatedAt: 1, note: null,
  };
  const medium = {
    ...gem, id: 22, fileId: 102, source: "system", category: "medium", name: "系统培养基", filename: "medium.json",
  };
  const state = reduce({
    type: "create", project: summary("a", "测试项目"), files: { gem: snapshot(gem), medium: snapshot(medium) },
  });
  const project = activeProject(state);
  assert.deepEqual(project.files, { gem, medium });
  assert.deepEqual(state.resources, []);

  const withDraft = workspaceReducer(state, draft("", [snapshot(project.files.gem)]));
  const changed = replaceGem(withDraft, "local.json");
  assert.deepEqual(activeProject(changed).files.gem, projectFile(103, "local.json"));
  assert.equal(activeProject(changed).files.medium.fileId, medium.fileId);
  assert.deepEqual(changed.drafts[draftKey(project)].attachments, [gem]);
});

test("按服务端顺序加载项目，翻页按 ID 去重，同名项目可以分别打开", () => {
  const state = reduce(
    { type: "project-page", items: [summary("3"), summary("2")], append: false },
    { type: "project-page", items: [summary("2"), summary("1")], append: true },
    { type: "open", projectId: "2" },
  );
  assert.deepEqual(listedProjects(state).map((p) => p.id), ["3", "2", "1"]);
  assert.equal(activeProject(state).files, null);
  assert.equal(activeProject(state).id, "2");
});

test("详情按项目隔离，列表刷新和切换会话保留文件、会话与草稿", () => {
  const gem = { kind: "project_file", name: "模型", filename: "model.json", fileId: 11, sizeBytes: 90 };
  const medium = { ...gem, name: "培养基", fileId: 12, filename: "medium.json" };
  const detail = { ...summary("a"), files: { gem, medium } };
  const page = { type: "project-page", items: [summary("a"), summary("b")], append: false };
  const first = reduce(page, { type: "open", projectId: "a" }, draft("开场"), { type: "send", id: "m1" }, draft("草稿"));
  assert.equal(activeProject(first).detailLoaded, false);
  const loaded = workspaceReducer(first, { type: "project-detail", detail });
  const other = workspaceReducer(loaded, { type: "open", projectId: "b" });
  assert.equal(activeProject(other).files, null);
  assert.equal(workspaceReducer(other, { type: "project-detail", detail }), other);
  const back = workspaceReducer(workspaceReducer(other, page), { type: "open", projectId: "a" });
  const project = activeProject(back);
  assert.equal(project.detailLoaded, true);
  assert.equal(project.activeConversation, "m1");
  assert.equal(back.drafts[draftKey(project)].text, "草稿");
  assert.deepEqual(snapshot(project.files.gem), gem);
  assert.deepEqual(project.files.medium, medium);
});

test("新项目仍需获取服务端文件 ID，更换后已引用的文件保持原样", () => {
  const created = reduce(create("a"));
  assert.equal(activeProject(created).detailLoaded, false);
  const gem = { kind: "project_file", fileId: 11, name: "模型", filename: "a.json", sizeBytes: 23 };
  const detail = { ...summary("a"), files: { gem, medium: { ...gem, fileId: 12 } } };
  const loaded = workspaceReducer(created, { type: "project-detail", detail });
  const project = activeProject(loaded);
  assert.equal(project.detailLoaded, true);
  const attached = workspaceReducer(loaded, draft("", [snapshot(project.files.gem)]));
  const changed = replaceGem(attached, "b.json");
  assert.equal(activeProject(changed).files.gem.name, "b.json");
  assert.deepEqual(changed.drafts[draftKey(project)].attachments, [gem]);
});

test("更换资料保留项目排序、会话和原附件，忽略迟到的旧详情", () => {
  const files = { gem: projectFile(11, "a.json"), medium: projectFile(12, "b.json") };
  const detail = { ...summary("a"), files };
  const state = reduce(
    { type: "project-page", items: [summary("b"), summary("a")], append: false },
    { type: "open", projectId: "a" }, { type: "project-detail", detail },
    draft("原消息", [snapshot(files.medium)]), { type: "send", id: "c1" }, draft("未发送"),
  );
  const repeated = workspaceReducer(state, { type: "change-file", detail });
  assert.deepEqual(repeated.projectIds, ["b", "a"]);
  const update = {
    ...detail,
    files: { gem: files.gem, medium: projectFile(13, "new.json") },
  };
  const changed = workspaceReducer(repeated, { type: "change-file", detail: update });
  assert.deepEqual(changed.projectIds, ["b", "a"]);
  const active = activeProject(changed);
  assert.deepEqual(active.files, update.files);
  assert.equal(active.detailLoaded, true);
  assert.equal(active.activeConversation, "c1");
  assert.equal(changed.drafts[draftKey(active)].text, "未发送");
  assert.deepEqual(active.conversations[0].messages[0].attachments, [files.medium]);
  assert.equal(workspaceReducer(changed, { type: "project-detail", detail }), changed);
  const other = workspaceReducer(state, { type: "open", projectId: "b" });
  assert.equal(workspaceReducer(other, { type: "change-file", detail: update }), other);
});

test("创建后刷新第一页保留文件，不会丢失其他页的会话和草稿", () => {
  const state = reduce(
    create("1"), draft("原会话"), { type: "send", id: "m" }, draft("未发送"),
    create("2"), { type: "project-page", items: [summary("2")], append: false },
  );
  assert.deepEqual(listedProjects(state).map((p) => p.id), ["2"]);
  assert.equal(activeProject(state).files.gem.name, "first.txt");
  const paged = workspaceReducer(state, { type: "project-page", items: [summary("1")], append: true });
  const opened = workspaceReducer(paged, { type: "open", projectId: "1" });
  assert.equal(activeProject(opened).conversations[0].title, "原会话");
  assert.equal(opened.drafts[draftKey(activeProject(opened))].text, "未发送");
});

test("同一系统资料可重复复制，个人副本改名、替换和删除都不改变原件", async () => {
  const source = systemItem("original", "protein");
  const first = personalCopy(source);
  const second = personalCopy(source);
  assert.notEqual(first.id, source.id);
  assert.notEqual(first.id, second.id);
  assert.equal(first.category, source.category);
  assert.equal(first.note, source.note);
  const state = reduce(
    { type: "save-resource", resource: first },
    { type: "save-resource", resource: second },
    { type: "save-resource", resource: { ...first, ...attachment("个人文件.txt", "替换") } },
  );
  assert.equal(await state.resources[0].file.text(), "替换");
  assert.equal(await second.file.text(), "original");
  assert.equal(source.name, "同名文件.txt");
  assert.equal(await source.file.text(), "original");
  const afterDelete = workspaceReducer(state, { type: "delete-resource", id: first.id });
  assert.deepEqual(afterDelete.resources, [second]);
});
