import type { AuthClient } from "../authClient";
import type { Resource } from "../types/workspace";

export async function uploadResource(
  apiFetch: AuthClient["apiFetch"],
  resource: Pick<Resource, "file" | "name" | "category" | "note">,
  signal?: AbortSignal,
) {
  const body = new FormData();
  body.set("file", resource.file);
  body.set("name", resource.name);
  body.set("category", resource.category);
  body.set("note", resource.note);

  let response: Response;
  try {
    response = await apiFetch("/api/resources/upload-resource", { method: "POST", body, signal });
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") throw error;
    throw new Error("未能确认上传结果，请检查网络连接。");
  }

  const result = await response.json().catch(() => null);
  if (response.status === 201 && result?.status_code === 201) return;
  if (response.status === 413) throw new Error("文件过大，请选择较小的文件。");
  if (response.status === 422) throw new Error("请检查资料名称、分类和文件后重试。");
  if (!response.ok || result?.status_code >= 400) {
    const message = result?.message ?? result?.detail;
    throw new Error(typeof message === "string" && message.trim() ? message : "资料上传失败，请稍后重试。");
  }
  throw new Error("服务器响应异常，未能确认上传结果。");
}
