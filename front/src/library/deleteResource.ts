import type { AuthClient } from "../authClient";
import type { ResourceSummary } from "../types/workspace";
import type { ResourcePage } from "./listResources";

export function pageAfterDeletion({ page, pageSize, total }: Pick<ResourcePage, "page" | "pageSize" | "total">) {
  const lastPage = Math.max(1, Math.ceil((total - 1) / pageSize));
  return Math.min(page, lastPage);
}

export async function deleteResource(
  apiFetch: AuthClient["apiFetch"], resource: ResourceSummary, signal?: AbortSignal,
): Promise<"deleted" | "missing"> {
  if (resource.source !== "personal") throw new Error("系统资料只读。");
  if (!Number.isSafeInteger(resource.id) || resource.id <= 0) throw new Error("资料 ID 无效。");

  let response: Response;
  try {
    response = await apiFetch(`/api/resources/${resource.id}`, { method: "DELETE", signal });
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") throw error;
    throw new Error("未能确认删除结果，请检查网络连接后刷新列表。");
  }
  signal?.throwIfAborted();
  if (response.status === 204) return "deleted";

  const result = await response.json().catch(() => null);
  signal?.throwIfAborted();
  // 只有业务接口返回的 404 才表示记录已不存在。
  if (response.status === 404) {
    if (result?.status_code === 404) return "missing";
    throw new Error("删除接口不可用，请确认后端服务已更新。");
  }
  if (response.ok) throw new Error("服务器响应异常，未能确认删除结果。");
  const message = result?.message ?? result?.detail;
  throw new Error(typeof message === "string" && message.trim() ? message : "资料删除失败，请稍后重试。");
}
