import type { AuthClient } from "../authClient";
import type { ProjectDetail, ProjectFiles, ProjectFileSummary, ProjectSummary } from "../types/workspace";

type ApiFetch = AuthClient["apiFetch"];
type ProjectFileResponse = { file_id: number; name: string; filename: string; size_bytes: number };
export type ProjectPage = { items: ProjectSummary[]; nextCursor: string | null };

const invalidList = "项目列表响应异常，请重试。";
const invalidDetail = "项目详情响应异常，请重试。";
const invalidRename = "未能确认项目名称，请刷新列表查看。";
const unconfirmed = "未能确认项目是否已创建，请先查看项目列表，避免重复创建。";

function readSummary(row: Record<string, unknown>, error: string): ProjectSummary {
  if (!row || typeof row.id !== "string" || !row.id || typeof row.name !== "string"
    || typeof row.created_at !== "string" || typeof row.updated_at !== "string") {
    throw new Error(error);
  }
  return { id: row.id, name: row.name, createdAt: row.created_at, updatedAt: row.updated_at };
}

async function request(apiFetch: ApiFetch, path: string, init: RequestInit, action: "create" | "list" | "detail" | "rename") {
  const creating = action === "create";
  const expected = creating ? 201 : 200;
  const operation = action === "rename" ? "修改项目名称" : action === "detail" ? "加载项目详情" : "加载项目列表";
  let response: Response;
  try {
    response = await apiFetch(path, init);
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") throw error;
    throw new Error(creating ? unconfirmed : "无法" + operation + "，请检查网络连接。");
  }

  const result = await response.json().catch(() => null);
  init.signal?.throwIfAborted();
  if (response.status === expected && result?.status_code === expected) return result.data;
  if (creating && (response.ok || response.status >= 500)) throw new Error(unconfirmed);
  if (response.status === 413) throw new Error("上传文件过大，请选择较小的文件。");
  const message = result?.message ?? result?.detail;
  if (typeof message === "string" && message.trim()) throw new Error(message);
  if (action === "rename" && response.status === 422) throw new Error("项目名称应为 1 至 40 个字符。");
  throw new Error(creating ? "请检查项目名称、GEM 模型和培养基后重试。" : operation + "失败，请重试。");
}

export async function listProjects(apiFetch: ApiFetch, cursor: string | null = null, signal?: AbortSignal): Promise<ProjectPage> {
  const params = new URLSearchParams({ limit: "30" });
  if (cursor) params.set("cursor", cursor);
  const data = await request(apiFetch, "/api/projects?" + params, { method: "GET", signal }, "list");
  if (!Array.isArray(data?.items) || (data.next_cursor !== null && typeof data.next_cursor !== "string")) {
    throw new Error(invalidList);
  }
  return {
    items: data.items.map((item: Record<string, unknown>) => readSummary(item, invalidList)),
    nextCursor: data.next_cursor,
  };
}

function readProjectFile(file: ProjectFileResponse): ProjectFileSummary {
  if (!file || !Number.isSafeInteger(file.file_id) || file.file_id <= 0
    || typeof file.name !== "string" || typeof file.filename !== "string"
    || !Number.isSafeInteger(file.size_bytes) || file.size_bytes < 0) {
    throw new Error(invalidDetail);
  }
  return {
    kind: "project_file", fileId: file.file_id, name: file.name,
    filename: file.filename, sizeBytes: file.size_bytes,
  };
}

export async function getProject(apiFetch: ApiFetch, id: string, signal?: AbortSignal): Promise<ProjectDetail> {
  const data = await request(apiFetch, "/api/projects/" + encodeURIComponent(id), { method: "GET", signal }, "detail");
  const summary = readSummary(data, invalidDetail);
  if (summary.id !== id) throw new Error(invalidDetail);
  return { ...summary, files: { gem: readProjectFile(data.gem), medium: readProjectFile(data.medium) } };
}

export async function renameProject(
  apiFetch: ApiFetch, id: string, name: string, signal?: AbortSignal,
): Promise<ProjectSummary> {
  const data = await request(apiFetch, "/api/projects/" + encodeURIComponent(id), {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: name.trim() }),
    signal,
  }, "rename");
  const summary = readSummary(data, invalidRename);
  if (summary.id !== id) throw new Error(invalidRename);
  return summary;
}

export async function createProject(
  apiFetch: ApiFetch, name: string, files: ProjectFiles, signal?: AbortSignal,
): Promise<ProjectSummary> {
  const body = new FormData();
  if (name.trim()) body.set("name", name.trim());
  for (const slot of ["gem", "medium"] as const) {
    const item = files[slot];
    if ("file" in item) {
      body.set(slot + "_file", item.file);
    } else {
      body.set(slot + "_resource_id", String(item.id));
      body.set(slot + "_file_id", String(item.fileId));
    }
  }
  const data = await request(apiFetch, "/api/projects", { method: "POST", body, signal }, "create");
  return readSummary(data, unconfirmed);
}
