import type { AuthClient } from "../authClient";
import type { ResourceSummary } from "../types/workspace";

type Draft = { name: string; note: string; sequence?: string };
type Changes = Partial<Draft>;

export function resourceChanges(resource: ResourceSummary, draft: Draft, originalText?: string): Changes {
  const changes: Changes = {};
  const name = draft.name.trim();
  const note = draft.note.trim();
  if (name !== resource.name.trim()) changes.name = name;
  if (note !== (resource.note ?? "").trim()) changes.note = note;
  // textarea 将换行统一为 LF。比较时忽略此差异，提交时保留用户输入。
  if (originalText !== undefined && draft.sequence !== undefined &&
      draft.sequence.replace(/\r\n?/g, "\n") !== originalText.replace(/\r\n?/g, "\n")) {
    changes.sequence = draft.sequence;
  }
  return changes;
}

export class ResourceUpdateError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function updateResource(
  apiFetch: AuthClient["apiFetch"], resource: ResourceSummary, changes: Changes, signal?: AbortSignal,
) {
  const { name, note, sequence } = changes;
  if (resource.source !== "personal") throw new Error("系统资料只读。");
  if (name === undefined && note === undefined && sequence === undefined) throw new Error("没有需要修改的内容。");
  if (name !== undefined && !name.trim()) throw new Error("资料名称不能为空。");
  if (sequence !== undefined && !sequence.trim()) throw new Error("序列不能为空。");
  if ([name, note, sequence].some((value) => value?.includes("\u0000"))) throw new Error("输入中包含无效字符。");

  // 只使用打开编辑窗口时的版本，不能在保存前用最新的 file_id 替换它。
  const body = { name, note, sequence, file_id: sequence === undefined ? undefined : resource.fileId };
  let response: Response;
  try {
    response = await apiFetch(`/api/resources/update-resource/${resource.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") throw error;
    throw new Error("未能确认保存结果，请检查网络连接。");
  }

  const result = await response.json().catch(() => null);
  signal?.throwIfAborted();
  if (response.status === 200 && result?.status_code === 200) return;
  const message = result?.message ?? result?.detail;
  const fallback = response.status === 422 ? "请检查填写的内容后重试。" : "资料修改失败，请稍后重试。";
  throw new ResourceUpdateError(typeof message === "string" && message.trim() ? message : fallback, response.status);
}
