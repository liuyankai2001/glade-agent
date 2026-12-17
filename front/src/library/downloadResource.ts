import type { AuthClient } from "../authClient";
import type { LibraryItem } from "../types/workspace";

export class ResourceDownloadError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

function downloadName(disposition: string | null, fallback: string) {
  const encoded = disposition?.match(/(?:^|;)\s*filename\*=UTF-8'[^']*'([^;]+)/i)?.[1];
  const plain = disposition?.match(/(?:^|;)\s*filename=(?:"([^"]+)"|([^;]+))/i);
  let name = plain?.[1] || plain?.[2];
  if (encoded) {
    try {
      name = decodeURIComponent(encoded);
    } catch {
      // 响应头编码有误时仍可使用列表中的原始文件名。
    }
  }
  for (const candidate of [name, fallback]) {
    const base = candidate?.split(/[\\/]/).pop()?.replace(/[\x00-\x1f\x7f]/g, "").trim();
    if (base && base !== "." && base !== "..") return base;
  }
  return "download";
}

export async function downloadResource(
  apiFetch: AuthClient["apiFetch"], resource: LibraryItem, signal?: AbortSignal,
): Promise<File> {
  signal?.throwIfAborted();
  if ("file" in resource) return resource.file;
  const { id, fileId, sizeBytes, filename } = resource;
  if (![id, fileId].every((n) => Number.isSafeInteger(n) && n > 0)) {
    throw new Error("资料或文件 ID 无效，请刷新列表。");
  }

  let response: Response;
  try {
    const path = "/api/resources/download-resource/" + id + "?file_id=" + fileId;
    response = await apiFetch(path, { method: "GET", cache: "no-store", signal });
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") throw error;
    throw new Error("无法下载资料，请检查网络连接后重试。");
  }
  signal?.throwIfAborted();
  if (!response.ok) {
    const result = await response.json().catch(() => null);
    signal?.throwIfAborted();
    if (response.status === 404 && result?.status_code !== 404) {
      throw new Error("下载接口不可用，请确认后端服务已更新。");
    }
    const message = result?.message ?? result?.detail;
    throw new ResourceDownloadError(
      typeof message === "string" && message.trim() ? message : "资料下载失败，请重试。", response.status,
    );
  }

  const type = response.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase();
  if (response.status !== 200 || type !== "application/octet-stream") {
    throw new Error("下载响应异常，未收到文件。");
  }
  const blob = await response.blob().catch(() => {
    signal?.throwIfAborted();
    throw new Error("下载中断，请检查网络连接后重试。");
  });
  signal?.throwIfAborted();
  const length = response.headers.get("Content-Length");
  if (!blob.size || blob.size !== sizeBytes || (length !== null && blob.size !== Number(length))) {
    throw new Error("下载文件大小不符，请刷新列表后重试。");
  }
  const name = downloadName(response.headers.get("Content-Disposition"), filename);
  return new File([blob], name, { type: blob.type });
}

export function saveDownload(file: File) {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.name;
  document.body.append(link);
  try {
    link.click();
  } finally {
    link.remove();
    // 给浏览器留出接管下载的时间。
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
