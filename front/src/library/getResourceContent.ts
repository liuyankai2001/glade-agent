import type { AuthClient } from "../authClient";
import type { LibraryItem, ResourceSummary } from "../types/workspace";

export const maxPreviewBytes = 10 * 1024;

export class ResourceContentError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

function checkSize(bytes: number) {
  if (bytes > maxPreviewBytes) {
    throw new ResourceContentError(`文件为 ${bytes} 字节，超过 10 KB（${maxPreviewBytes} 字节）的预览上限。`, 422);
  }
}

async function fetchContent(
  apiFetch: AuthClient["apiFetch"], resource: ResourceSummary, signal?: AbortSignal,
): Promise<string> {
  const path = `/api/resources/${resource.id}/content?file_id=${resource.fileId}`;
  let response: Response;
  try {
    response = await apiFetch(path, { method: "GET", cache: "no-store", signal });
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") throw error;
    throw new Error("无法读取正文，请检查网络连接。");
  }

  const result = await response.json().catch(() => null);
  signal?.throwIfAborted();
  if (!response.ok || result?.status_code !== 200) {
    const message = result?.message ?? result?.detail;
    throw new ResourceContentError(
      typeof message === "string" && message.trim() ? message : "获取资料内容失败，请重试。",
      response.status,
    );
  }
  if (typeof result.content !== "string") throw new Error("资料正文格式异常，请重试。");
  return result.content;
}

export async function getResourceContent(
  apiFetch: AuthClient["apiFetch"], resource: LibraryItem, signal?: AbortSignal,
): Promise<string> {
  signal?.throwIfAborted();
  const local = "file" in resource;
  checkSize(local ? resource.file.size : resource.sizeBytes);

  const text = local ? await resource.file.text() : await fetchContent(apiFetch, resource, signal);
  signal?.throwIfAborted();
  checkSize(new TextEncoder().encode(text).length);
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/.test(text)) {
    throw new ResourceContentError("文件包含异常字符，无法预览！", 422);
  }
  return text;
}
