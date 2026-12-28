import type { AuthClient } from "../authClient";
import type { GemBuildFiles, GemBuildSelection } from "../types/workspace";

type BuildRequest = {
  modelName: string;
  files: Required<GemBuildFiles>;
};

// 资料库只引用选中时的版本。本地文件按加入 files 的顺序编号，同名文件也能区分。
function buildBody({ modelName, files }: BuildRequest): FormData {
  const uploads: File[] = [];
  function input(item: GemBuildSelection) {
    if (item.source !== "local") {
      return { kind: "resource", resource_id: String(item.id), file_id: String(item.fileId) };
    }
    const index = uploads.length;
    uploads.push(item.file);
    return { kind: "local", file_index: index };
  }

  const payload = JSON.stringify({
    task_type: "gem_build",
    // 工作区项目目前只有本页临时 ID，不能用它关联服务端项目。
    project_id: null,
    inputs: {
      model_name: modelName.trim(),
      reference_model: input(files.model),
      reference_genome: input(files.reference),
      target_genome: input(files.target),
    },
  });

  const body = new FormData();
  body.set("payload", payload);
  for (const file of uploads) body.append("files", file);
  return body;
}

const unconfirmed = "未能确认任务是否已提交，请检查网络后用原表单重试。";

export async function createGemBuildTask(
  apiFetch: AuthClient["apiFetch"], draft: BuildRequest, requestId: string, signal?: AbortSignal,
): Promise<string> {
  const body = buildBody(draft);
  const headers = new Headers({ "Idempotency-Key": requestId });
  let response: Response;
  try {
    response = await apiFetch("/api/tasks", { method: "POST", body, headers, signal });
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") throw error;
    throw new Error(unconfirmed);
  }

  const result = await response.json().catch(() => null);
  signal?.throwIfAborted();
  if (response.ok) {
    const task = result?.data;
    if (response.status !== 201 || result?.status_code !== 201 || task?.status !== "queued" ||
        typeof task.id !== "string" || !task.id.trim()) throw new Error(unconfirmed);
    return task.id;
  }

  if (response.status === 404 && result?.status_code !== 404) {
    throw new Error("任务提交接口暂不可用，请确认后端已接入。");
  }
  if (response.status === 409 && result?.code === "SOURCE_CHANGED") {
    throw new Error("资料内容已变化，请从资料库重新选择后提交。");
  }
  if (response.status === 413) throw new Error("上传文件过大，请选择较小的文件。");
  if (response.status >= 500) throw new Error("任务服务暂不可用，请稍后用原表单重试。");
  const message = result?.message ?? result?.detail;
  throw new Error(typeof message === "string" && message.trim() ? message : "请检查模型名称和三份资料后重试。");
}
