export async function refreshAccessToken(signal: AbortSignal): Promise<string | null> {
  const response = await fetch("/api/auth/refresh", {
    method: "POST",
    credentials: "same-origin",
    signal,
  });
  if (response.status === 401) return null;
  if (response.status !== 200) throw new Error("Session refresh failed");

  const { access_token }: { access_token?: unknown } = await response.json();
  if (typeof access_token !== "string" || !access_token.trim()) {
    throw new Error("Invalid session refresh response");
  }
  return access_token;
}

// 仅用于判断续期时机和防止跨账号重放。令牌的真实性仍由服务端校验。
function readToken(value: string) {
  try {
    const payload = value.split(".")[1].replaceAll("-", "+").replaceAll("_", "/");
    const { sub, exp } = JSON.parse(atob(payload));
    if (typeof sub === "string" && Number.isFinite(exp)) {
      return { value, subject: sub, expiresAt: exp * 1000 };
    }
  } catch {
    // 无法读取过期时间时仍可由服务端返回 401 触发续期。
  }
  return { value, subject: null, expiresAt: Infinity };
}

export function createAuthClient(accessToken: string, onExpired: (message: string) => void) {
  const lifetime = new AbortController();
  let current = readToken(accessToken);
  let refreshing: Promise<void> | undefined;

  function expire(message = "登录已失效，请重新登录。") {
    if (lifetime.signal.aborted) return;
    lifetime.abort();
    onExpired(message);
  }

  function renew() {
    refreshing ??= refreshAccessToken(lifetime.signal)
      .then((token) => {
        if (lifetime.signal.aborted) return;
        if (!token) return expire();
        const next = readToken(token);
        if (next.subject !== current.subject) return expire("登录账号已变化，请重新登录。");
        current = next;
      })
      .catch(() => expire("更新登录状态失败，请重新登录。"))
      .finally(() => { refreshing = undefined; });
    return refreshing;
  }

  function renewIfExpired() {
    return Date.now() >= current.expiresAt ? renew() : refreshing;
  }

  // 工作区的部分操作只更新本地状态。空闲期间不轮询，也不为每次切页发请求。
  function watchActivity(target: EventTarget) {
    const listeners = new AbortController();
    const signal = AbortSignal.any([lifetime.signal, listeners.signal]);
    for (const event of ["click", "keydown", "focus"]) {
      target.addEventListener(event, renewIfExpired, { capture: true, signal });
    }
    return () => listeners.abort();
  }

  async function apiFetch(path: string, init: RequestInit = {}) {
    const isMe = path === "/api/auth/me";
    if (!path.startsWith("/api/") || (path.startsWith("/api/auth/") && !isMe)) {
      throw new TypeError("仅支持需要登录的同源 API");
    }
    const signal = init.signal ? AbortSignal.any([lifetime.signal, init.signal]) : lifetime.signal;
    signal.throwIfAborted();
    const headers = new Headers(init.headers);
    if (init.method?.toUpperCase() === "POST" && !headers.has("Idempotency-Key")) {
      headers.set("Idempotency-Key", crypto.randomUUID());
    }

    async function send() {
      signal.throwIfAborted();
      headers.set("Authorization", `Bearer ${current.value}`);
      const result = await fetch(path, { ...init, headers, signal, mode: "same-origin" });
      signal.throwIfAborted();
      return result;
    }

    const pending = isMe ? refreshing : renewIfExpired();
    if (pending) await pending;
    let sentToken = current;
    let response = await send();
    if (response.status === 401 && !isMe) {
      // 旧请求的 401 可能晚于其他请求的刷新结果到达。
      if (sentToken === current) await renew();
      sentToken = current;
      response = await send();
    }
    if (response.status === 401 && sentToken === current) expire();
    signal.throwIfAborted();
    return response;
  }

  return { apiFetch, watchActivity, close: () => lifetime.abort() };
}

export type AuthClient = ReturnType<typeof createAuthClient>;
