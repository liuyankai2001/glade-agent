import type { AuthClient } from "../authClient";
import type { ResourceSummary } from "../types/workspace";

export class ResourceCopyError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

const unconfirmed = "未能确认复制结果，请先在「我的资料库」中查看是否已有副本。";

export async function copyResource(
  apiFetch: AuthClient["apiFetch"], resource: ResourceSummary, signal?: AbortSignal,
): Promise<void> {
  if (resource.source !== "system") throw new Error("只能复制系统资料。");

  let response: Response;
  try {
    response = await apiFetch(`/api/resources/copy-resource/${resource.id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ file_id: resource.fileId }),
      signal,
    });
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") throw error;
    throw new Error(unconfirmed);
  }

  const result = await response.json().catch(() => null);
  signal?.throwIfAborted();
  if (response.status === 201 && result?.status_code === 201) return;
  if (response.ok) throw new Error(unconfirmed);
  if (response.status === 404 && result?.status_code !== 404) {
    throw new Error("复制接口不可用，请确认后端服务已更新。");
  }
  const message = result?.message ?? result?.detail;
  throw new ResourceCopyError(
    typeof message === "string" && message.trim() ? message : "资料复制失败，请稍后重试。", response.status,
  );
}
