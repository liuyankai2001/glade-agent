import { test } from "node:test";
import assert from "node:assert/strict";
import { activeProject, draftKey, initialState, workspaceReducer } from "../src/workspace/workspaceState.ts";
import { snapshot } from "../src/types/workspace.ts";

function attachment(name, content = name) {
  return { name, file: new File([content], name) };
}

function create(id, source = attachment("first.txt")) {
  return {
    type: "create", id, name: "同名项目",
    files: { gem: snapshot(source), medium: attachment("second.txt") },
  };
}

function draft(text, attachments = []) {
  return { type: "draft", draft: { text, attachments } };
}

function reduce(...actions) {
  return actions.reduce(workspaceReducer, initialState);
}

test("空白工作区没有示例记录，新建会话在首条有效消息后入列", () => {
  const state = reduce(create("a"), draft("   "), { type: "send", id: "skip" });
  assert.equal(activeProject(state).conversations.length, 0);
  const first = workspaceReducer(state, draft("  为周会做准备\n下一行"));
  const next = workspaceReducer(first, { type: "send", id: "c1" });
  const chat = activeProject(next).conversations[0];
  assert.equal(chat.title, "为周会做准备");
  assert.equal(chat.messages[0].text, "为周会做准备\n下一行");
  assert.deepEqual(next.drafts, {});
  assert.equal(initialState.projects.length, 0);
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
  const updated = workspaceReducer(state, { type: "change-file", slot: "gem", attachment: attachment("second-copy.txt") });
  assert.equal(activeProject(updated).files.gem.name, "second-copy.txt");
  assert.equal(activeProject(updated).files.medium, activeProject(state).files.medium);
  assert.equal(updated.projects.find((p) => p.id === "a").files.gem.name, "original.txt");
});
