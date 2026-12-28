import { useEffect, useMemo, useState } from "react";
import type { AuthClient } from "../authClient";
import { listResources, mergeResourcePage, type ResourcePage, type ResourceQuery } from "./listResources";

type LoadedList = { request: ResourceQuery; data: ResourcePage; firstPage: number };

function canAppend(previous: LoadedList | undefined, next: ResourceQuery): previous is LoadedList {
  return !!previous && previous.request.source === next.source && previous.request.category === next.category
    && previous.request.pageSize === next.pageSize
    && previous.request.sort === next.sort && previous.request.q === next.q && previous.data.page + 1 === next.page;
}

export function useResourceList(apiFetch: AuthClient["apiFetch"], route: ResourceQuery, delay = 0) {
  const { source, category, sort, page, pageSize, q } = route;
  const [revision, setRevision] = useState(0);
  const request = useMemo(() => ({ source, category, sort, page, pageSize, q }), [source, category, sort, page, pageSize, q, revision]);
  const [loaded, setLoaded] = useState<LoadedList>();
  const [failure, setFailure] = useState<{ request: ResourceQuery; message: string }>();

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const timer = window.setTimeout(async () => {
      try {
        const next = await listResources(apiFetch, request, signal);
        if (signal.aborted) return;
        setLoaded((previous) => {
          if (canAppend(previous, request)) {
            return { request, data: mergeResourcePage(previous.data, next), firstPage: previous.firstPage };
          }
          // 刷新或直接打开第 N 页时，只取这一页，避免按页码重复请求所有前页。
          return { request, data: next, firstPage: next.page };
        });
      } catch (cause) {
        if (!signal.aborted) {
          setFailure({ request, message: cause instanceof Error ? cause.message : "获取资料列表失败，请重试。" });
        }
      }
    }, delay);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [apiFetch, request, delay]);

  const current = loaded?.request === request;
  const error = failure?.request === request ? failure.message : "";
  const visible = current || canAppend(loaded, request) ? loaded : undefined;
  const scopeTotal = loaded?.request.source === source && loaded.request.category === category
    ? loaded.data.scopeTotal : undefined;
  return {
    results: visible?.data, firstPage: visible?.firstPage ?? page, scopeTotal,
    loading: !current && !error, error, reload: () => setRevision((n) => n + 1),
  };
}
