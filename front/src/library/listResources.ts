import type { AuthClient } from "../authClient";
import type { Category, LibrarySource, ResourceSummary } from "../types/workspace";

export type ResourceQuery = {
  source: LibrarySource;
  category: Category;
  sort: "updated_desc" | "updated_asc" | "name_asc";
  q?: string;
  page: number;
  pageSize?: number;
};

export type ResourcePage = {
  items: ResourceSummary[];
  total: number;
  scopeTotal: number;
  page: number;
  pageSize: number;
};

const invalidResponse = "资料列表响应异常，请重试。";

function readSummary(value: unknown, query: ResourceQuery): ResourceSummary {
  if (!value || typeof value !== "object") throw new Error(invalidResponse);
  const row = value as Record<string, unknown>;
  const updatedAt = typeof row.updated_at === "string" ? Date.parse(row.updated_at) : NaN;
  if (row.source !== query.source || row.category !== query.category ||
      !isCount(row.id) || !isCount(row.file_id) || !isCount(row.size_bytes) ||
      typeof row.filename !== "string" || (row.name !== null && typeof row.name !== "string") ||
      (row.note != null && typeof row.note !== "string") || !Number.isFinite(updatedAt)) {
    throw new Error(invalidResponse);
  }
  return {
    id: row.id, fileId: row.file_id, source: query.source, category: query.category,
    name: row.name?.trim() || row.filename, note: row.note ?? null,
    filename: row.filename, sizeBytes: row.size_bytes, updatedAt,
  };
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

export async function listResources(
  apiFetch: AuthClient["apiFetch"], query: ResourceQuery, signal?: AbortSignal,
): Promise<ResourcePage> {
  const { source, category, sort, page, pageSize = 30 } = query;
  const params = new URLSearchParams({ source, category, sort, page: String(page), page_size: String(pageSize) });
  const keyword = query.q?.trim();
  if (keyword) params.set("q", keyword);

  let response: Response;
  try {
    response = await apiFetch("/api/resources/list/resources?" + params, { method: "GET", signal });
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") throw error;
    throw new Error("无法获取资料列表，请检查网络连接。");
  }

  const result = await response.json().catch(() => null);
  signal?.throwIfAborted();
  if (!response.ok || result?.status_code !== 200) {
    const message = result?.message ?? result?.detail;
    throw new Error(typeof message === "string" && message.trim() ? message : "获取资料列表失败，请重试。");
  }
  const data = result.data;
  if (!Array.isArray(data?.items) || data.page !== page || data.page_size !== pageSize ||
      !isCount(data.total) || !isCount(data.scope_total)) throw new Error(invalidResponse);

  return {
    items: data.items.map((item: unknown) => readSummary(item, query)),
    page, pageSize, total: data.total, scopeTotal: data.scope_total,
  };
}

export function mergeResourcePage(previous: ResourcePage | undefined, next: ResourcePage): ResourcePage {
  if (!previous || next.page === 1) return next;
  // 翻页期间有新资料插入时，相邻页可能包含同一条记录。
  const byId = new Map(previous.items.map((item) => [item.id, item]));
  for (const item of next.items) byId.set(item.id, item);
  return { ...next, items: [...byId.values()] };
}
