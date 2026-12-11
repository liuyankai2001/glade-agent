import { useEffect, useState } from "react";

const draftKey = "glade.auth.registration-email-code";
const defaultCooldownSeconds = 60;

type RegistrationDraft = {
  email: string;
  deadlines: Record<string, number>;
};

type CodeResponse = {
  status_code: number;
  message: string;
  retry_after_seconds: number;
};

type CodeFeedback = {
  email: string;
  message: string;
  isError: boolean;
};

export function readAuthSession(key: string) {
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeAuthSession(key: string, value: string) {
  try {
    window.sessionStorage.setItem(key, value);
  } catch {
    // The form can still run when browser storage is unavailable.
  }
}

function readRegistrationDraft(): RegistrationDraft {
  try {
    const stored = JSON.parse(readAuthSession(draftKey) ?? "null") as Partial<RegistrationDraft> | null;
    const now = Date.now();
    return {
      email: typeof stored?.email === "string" ? stored.email : "",
      deadlines: Object.fromEntries(
        Object.entries(stored?.deadlines ?? {}).filter(([, deadline]) => Number.isFinite(deadline) && deadline > now),
      ),
    };
  } catch {
    return { email: "", deadlines: {} };
  }
}

function normalizeEmail(email: string) {
  const trimmed = email.trim();
  const domainStart = trimmed.lastIndexOf("@") + 1;
  if (domainStart === 0) return trimmed;
  return trimmed.slice(0, domainStart) + trimmed.slice(domainStart).toLowerCase();
}

function isCodeResponse(value: unknown): value is CodeResponse {
  if (value === null || typeof value !== "object") return false;

  const response = value as Partial<CodeResponse>;
  return (
    (response.status_code === 200 || response.status_code === 429 || response.status_code === 502) &&
    typeof response.message === "string" &&
    typeof response.retry_after_seconds === "number" &&
    Number.isInteger(response.retry_after_seconds) &&
    response.retry_after_seconds >= 0
  );
}

async function sendEmailCode(email: string): Promise<CodeResponse> {
  const response = await fetch("/api/auth/register/email-code", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email }),
  });

  if (response.status === 422) {
    return { status_code: 422, message: "请输入有效的邮箱地址。", retry_after_seconds: 0 };
  }

  if (!response.ok && response.status !== 429) {
    throw new Error("Email code request failed");
  }

  const body: unknown = await response.json();
  if (!isCodeResponse(body)) {
    throw new Error("Invalid email code response");
  }

  return body;
}

export function useRegisterEmailCode() {
  const [draft, setDraft] = useState(readRegistrationDraft);
  const [now, setNow] = useState(Date.now);
  const [isSending, setIsSending] = useState(false);
  const [feedback, setFeedback] = useState<CodeFeedback | null>(null);
  const email = normalizeEmail(draft.email);
  const deadline = draft.deadlines[email] ?? 0;
  const secondsRemaining = Math.max(0, Math.ceil((deadline - now) / 1000));
  const isCoolingDown = secondsRemaining > 0;

  useEffect(() => {
    writeAuthSession(draftKey, JSON.stringify(draft));
  }, [draft]);

  useEffect(() => {
    if (!isCoolingDown) return;

    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [isCoolingDown]);

  function setEmail(value: string) {
    setNow(Date.now());
    setDraft((current) => ({ ...current, email: value }));
    setFeedback(null);
  }

  function setCooldown(address: string, seconds: number) {
    const currentTime = Date.now();
    setNow(currentTime);
    setDraft((current) => {
      const deadlines = Object.fromEntries(
        Object.entries(current.deadlines).filter(([key, until]) => key !== address && until > currentTime),
      );
      if (seconds > 0) {
        deadlines[address] = currentTime + seconds * 1000;
      }
      return { ...current, deadlines };
    });
  }

  async function requestCode() {
    if (!email || isSending || deadline > Date.now()) return;

    setIsSending(true);
    setFeedback(null);
    setCooldown(email, defaultCooldownSeconds);

    try {
      const response = await sendEmailCode(email);
      setCooldown(email, response.retry_after_seconds);
      setFeedback({
        email,
        message: response.message,
        isError: response.status_code === 502 || response.status_code === 422,
      });
    } catch {
      setCooldown(email, 0);
      setFeedback({ email, message: "验证码发送失败，请重试。", isError: true });
    } finally {
      setIsSending(false);
    }
  }

  return {
    email: draft.email,
    normalizedEmail: email,
    setEmail,
    requestCode,
    isSending,
    secondsRemaining,
    feedback: feedback?.email === email ? feedback : null,
  };
}
