import type { AuthClient } from "../authClient";

export const taskLabels = {
  queued: "排队中",
  running: "执行中",
  succeeded: "已完成",
  failed: "失败",
  cancelled: "已取消",
} as const;

export type TaskSummary = {
  id: string;
  title: string;
  task_type: string;
  source: "manual" | "agent";
  status: keyof typeof taskLabels;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
};

export type TaskList = {
  items: TaskSummary[];
  total: number;
  page: number;
  page_size: number;
};

export type TaskDetail = TaskSummary & {
  model_name: string | null;
  error_message: string | null;
  artifacts: { filename: string }[];
};

export function isActive(task: TaskSummary) {
  return task.status === "queued" || task.status === "running";
}

export function taskUrl(id?: string, page = 1) {
  const path = id ? "/tasks/" + encodeURIComponent(id) : "/tasks";
  return page > 1 ? path + "?page=" + page : path;
}

export function duration(task: TaskSummary, now: number) {
  if (!task.started_at) return "—";
  const end = task.finished_at ? Date.parse(task.finished_at) : now;
  const seconds = Math.max(0, Math.floor((end - Date.parse(task.started_at)) / 1000));
  if (seconds < 60) return seconds + " 秒";
  if (seconds < 3600) return Math.floor(seconds / 60) + " 分 " + seconds % 60 + " 秒";
  return Math.floor(seconds / 3600) + " 小时 " + Math.floor(seconds % 3600 / 60) + " 分";
}

type ApiFetch = AuthClient["apiFetch"];
const invalid = "任务数据格式异常，请稍后重试。";
const unconfirmed = "未能确认取消结果，请返回任务详情核对状态。";

async function request(apiFetch: ApiFetch, path: string, signal?: AbortSignal, method: "GET" | "POST" = "GET") {
  const cancelling = method === "POST";
  let response: Response;
  try {
    response = await apiFetch(path, { method, signal, cache: "no-store" });
  } catch (cause) {
    if (cause instanceof Error && cause.name === "AbortError") throw cause;
    throw new Error(cancelling ? unconfirmed : "连接失败，请检查网络后重试。");
  }
  const result = await response.json().catch(() => null);
  signal?.throwIfAborted();
  if (response.status === 404 && result?.code === "NOT_FOUND") {
    throw new Error(cancelling ? "任务不存在或无权操作。" : "任务不存在或无权查看。");
  }
  if (response.status === 404 || response.status === 405) {
    throw new Error(cancelling ? "取消任务接口尚未接入。" : "任务查询接口尚未接入。");
  }
  if (!response.ok) throw new Error(cancelling ? unconfirmed : "暂时无法获取任务，请稍后重试。");
  if (result?.status_code !== 200 || !result.data) throw new Error(cancelling ? unconfirmed : invalid);
  return result.data;
}

function validTask(item: TaskSummary) {
  return typeof item?.id === "string" && item.id.length > 0 && typeof item.title === "string"
    && Object.hasOwn(taskLabels, item.status) && (item.source === "manual" || item.source === "agent")
    && Number.isFinite(Date.parse(item.created_at))
    && [item.started_at, item.finished_at].every((v) => v === null || Number.isFinite(Date.parse(v)));
}

export async function listTasks(apiFetch: ApiFetch, page: number, signal?: AbortSignal): Promise<TaskList> {
  const data: TaskList = await request(apiFetch, "/api/tasks?page=" + page + "&page_size=30", signal);
  if (data.page !== page || data.page_size !== 30 || !Number.isSafeInteger(data.total) || data.total < 0
    || !Array.isArray(data.items) || !data.items.every(validTask)) throw new Error(invalid);
  return data;
}

export async function getTask(apiFetch: ApiFetch, id: string, signal?: AbortSignal): Promise<TaskDetail> {
  const data: TaskDetail = await request(apiFetch, "/api/tasks/" + encodeURIComponent(id), signal);
  if (!validTask(data) || data.id !== id || !Array.isArray(data.artifacts)
    || !data.artifacts.every((file) => typeof file?.filename === "string")
    || (data.model_name !== null && typeof data.model_name !== "string")
    || (data.error_message !== null && typeof data.error_message !== "string")) throw new Error(invalid);
  return data;
}

export async function cancelTask(
  apiFetch: ApiFetch, id: string, signal?: AbortSignal,
): Promise<"cancelled" | "succeeded" | "failed"> {
  const data = await request(apiFetch, "/api/tasks/" + encodeURIComponent(id) + "/cancel", signal, "POST");
  // 等待用户确认时，任务可能已经完成或失败。
  const { status } = data;
  if (data.id !== id || (status !== "cancelled" && status !== "succeeded" && status !== "failed")) {
    throw new Error(unconfirmed);
  }
  return status;
}
