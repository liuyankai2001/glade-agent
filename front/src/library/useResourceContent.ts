import { useEffect, useState } from "react";
import type { AuthClient } from "../authClient";
import { acceptsText, type LibraryItem } from "../types/workspace";
import { getResourceContent, ResourceContentError } from "./getResourceContent";

type Result = { resource: LibraryItem; text?: string; error?: Error };

// 详情切换到编辑时沿用同一份正文。关闭窗口、切换资料或重试时取消旧请求。
export function useResourceContent(apiFetch: AuthClient["apiFetch"], resource?: LibraryItem) {
  const [result, setResult] = useState<Result>();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!resource || !acceptsText(resource.category)) {
      setResult(undefined);
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    const timer = window.setTimeout(async () => {
      try {
        const text = await getResourceContent(apiFetch, resource, signal);
        if (!signal.aborted) setResult({ resource, text });
      } catch (cause) {
        const error = cause instanceof Error ? cause : new Error("无法读取正文，请重试。");
        if (!signal.aborted) setResult({ resource, error });
      }
    }, 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [apiFetch, resource, attempt]);

  const current = result?.resource === resource ? result : undefined;
  const error = current?.error;
  return {
    text: current?.text,
    error,
    status: error instanceof ResourceContentError ? error.status : undefined,
    retry() { setResult(undefined); setAttempt((n) => n + 1); },
  };
}

export type ResourceContent = ReturnType<typeof useResourceContent>;
