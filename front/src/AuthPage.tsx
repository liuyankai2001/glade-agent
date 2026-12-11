import { useEffect, useState, type FormEvent, type MouseEvent, type ReactNode } from "react";
import { readAuthSession, useRegisterEmailCode, writeAuthSession } from "./useRegisterEmailCode";

const authLabels = {
  login: "登录",
  register: "注册",
} as const;

type AuthMode = keyof typeof authLabels;
type FieldName = "username" | "email" | "emailCode" | "password" | "confirmPassword";
type FieldErrors = Partial<Record<FieldName, string>>;
type RegistrationResponse = {
  access_token?: string | null;
  message?: string;
  detail?: { msg?: string }[];
};

const robotUrl = `${import.meta.env.BASE_URL}glade-robot.webp`;
const authModeKey = "glade.auth.mode";
const registrationFailure = "注册暂时失败，请稍后重试。";

export function AuthPage() {
  const [mode, setMode] = useState<AuthMode>(() =>
    readAuthSession(authModeKey) === "register" ? "register" : "login",
  );
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [sessionCheck, setSessionCheck] = useState<"checking" | "restored" | "no-session" | "failed">("checking");
  const [isRegistering, setIsRegistering] = useState(false);
  const emailCode = useRegisterEmailCode();

  useEffect(() => {
    const controller = new AbortController();

    async function restoreSession() {
      try {
        const response = await fetch("/api/auth/refresh", {
          method: "POST",
          credentials: "same-origin",
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;

        if (response.status === 401) {
          setMode("login");
          writeAuthSession(authModeKey, "login");
          setSessionCheck("no-session");
          return;
        }

        if (response.status !== 200) throw new Error("Session refresh failed");

        const { access_token }: { access_token?: unknown } = await response.json();
        if (controller.signal.aborted) return;
        if (typeof access_token !== "string" || !access_token.trim()) {
          throw new Error("Invalid session refresh response");
        }

        setAccessToken(access_token);
        setSessionCheck("restored");
      } catch {
        if (!controller.signal.aborted) setSessionCheck("failed");
      }
    }

    void restoreSession();
    return () => controller.abort();
  }, []);

  function changeMode(option: AuthMode) {
    setMode(option);
    writeAuthSession(authModeKey, option);
  }

  return (
    <main className="auth-page">
      <section className="auth-card" aria-labelledby="auth-title">
        <h1 className="auth-brand" id="auth-title">
          <img src={robotUrl} width={64} height={64} alt="" />
          GLADE
        </h1>

        {sessionCheck === "checking" ? (
          <p className="auth-feedback auth-status" role="status">正在检查登录状态…</p>
        ) : accessToken ? (
          <p className="auth-feedback auth-status" role="status">
            {sessionCheck === "restored" ? "已登录。" : "注册成功，已登录。"}
          </p>
        ) : (
          <>
            {sessionCheck === "failed" && (
              <p className="auth-feedback" role="alert">恢复登录失败，请刷新页面重试。</p>
            )}
            <div className="auth-tabs" role="group" aria-label="账户操作">
              {(["login", "register"] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  aria-pressed={mode === option}
                  disabled={isRegistering}
                  onClick={() => changeMode(option)}
                >
                  {authLabels[option]}
                </button>
              ))}
            </div>

            <AuthForm
              key={mode}
              mode={mode}
              emailCode={emailCode}
              isRegistering={isRegistering}
              onRegistering={setIsRegistering}
              onRegistered={setAccessToken}
            />
          </>
        )}
      </section>
    </main>
  );
}

function getEmailError(email: HTMLInputElement) {
  if (email.validity.valueMissing) {
    return "请输入邮箱。";
  }
  if (email.validity.typeMismatch) {
    return "请输入有效的邮箱地址。";
  }
}

function AuthForm({ mode, emailCode, isRegistering, onRegistering, onRegistered }: {
  mode: AuthMode;
  emailCode: ReturnType<typeof useRegisterEmailCode>;
  isRegistering: boolean;
  onRegistering: (registering: boolean) => void;
  onRegistered: (accessToken: string) => void;
}) {
  const [errors, setErrors] = useState<FieldErrors>({});
  const [status, setStatus] = useState("");
  const action = authLabels[mode];
  const isRegister = mode === "register";
  const codeFeedback = isRegister && !status ? emailCode.feedback : null;
  const codeButtonLabel = emailCode.secondsRemaining > 0
    ? `${emailCode.secondsRemaining} 秒后重发`
    : emailCode.isSending ? "发送中…" : "获取验证码";

  function handleInput(event: FormEvent<HTMLFormElement>) {
    const input = event.target as HTMLInputElement;
    setStatus("");
    if (input.type === "checkbox") return;

    const field = input.name as FieldName;
    setErrors((current) => {
      const next = { ...current };
      delete next[field];
      if (field === "password") {
        delete next.confirmPassword;
      }
      return next;
    });
  }

  function handleCodeRequest(event: MouseEvent<HTMLButtonElement>) {
    const email = event.currentTarget.form!.elements.namedItem("email") as HTMLInputElement;
    const error = getEmailError(email);
    setErrors((current) => ({ ...current, email: error }));

    if (error) {
      setStatus("");
      email.focus();
      return;
    }

    setStatus("");
    void emailCode.requestCode();
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isRegistering) return;

    const { elements } = event.currentTarget;
    const username = elements.namedItem("username") as HTMLInputElement;
    const password = elements.namedItem("password") as HTMLInputElement;
    const confirmation = elements.namedItem("confirmPassword") as HTMLInputElement | null;
    const verificationCode = (elements.namedItem("emailCode") as HTMLInputElement | null)?.value.trim() ?? "";
    const next: FieldErrors = {};

    if (!username.value.trim()) {
      next.username = "请输入用户名。";
    }

    if (isRegister) {
      const email = elements.namedItem("email") as HTMLInputElement;
      const emailError = getEmailError(email);

      if (emailError) {
        next.email = emailError;
      }
      if (!verificationCode) {
        next.emailCode = "请输入邮箱验证码。";
      }
    }

    if (password.validity.valueMissing) {
      next.password = "请输入密码。";
    }

    if (confirmation?.validity.valueMissing) {
      next.confirmPassword = "请再次输入密码。";
    } else if (confirmation && confirmation.value !== password.value) {
      next.confirmPassword = "两次输入的密码不一致。";
    }

    setErrors(next);
    const firstInvalidField = Object.keys(next)[0];
    if (firstInvalidField) {
      setStatus("");
      (elements.namedItem(firstInvalidField) as HTMLInputElement).focus();
      return;
    }

    if (!isRegister) {
      setStatus(`${action}服务尚未接入。`);
      return;
    }

    onRegistering(true);
    setStatus("");
    try {
      const response = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: username.value,
          email: emailCode.normalizedEmail,
          email_code: verificationCode,
          password: password.value,
        }),
      });
      const result: RegistrationResponse | null = await response.json();

      if (response.status === 201) {
        if (typeof result?.access_token !== "string" || !result.access_token.trim()) {
          throw new Error("Invalid registration response");
        }
        onRegistered(result.access_token);
        return;
      }

      const message = result?.message ?? result?.detail?.[0]?.msg;
      setStatus(typeof message === "string" && message ? message : registrationFailure);
    } catch {
      setStatus(registrationFailure);
    } finally {
      onRegistering(false);
    }
  }

  return (
    <form
      className="auth-form"
      aria-label={action}
      aria-busy={isRegistering}
      method="post"
      noValidate
      onInput={handleInput}
      onSubmit={handleSubmit}
    >
      <AuthField
        name="username"
        label="用户名"
        placeholder="输入用户名"
        autoComplete="username"
        error={errors.username}
      />

      {isRegister && (
        <>
          <AuthField
            name="email"
            label="邮箱"
            type="email"
            placeholder="name@example.com"
            autoComplete="email"
            error={errors.email}
            value={emailCode.email}
            onValueChange={emailCode.setEmail}
          />
          <AuthField
            name="emailCode"
            label="邮箱验证码"
            placeholder="输入验证码"
            autoComplete="one-time-code"
            error={errors.emailCode}
            action={
              <button
                className="auth-request-code"
                type="button"
                aria-controls="auth-emailCode"
                disabled={isRegistering || emailCode.isSending || emailCode.secondsRemaining > 0}
                onClick={handleCodeRequest}
              >
                {codeButtonLabel}
              </button>
            }
          />
        </>
      )}
      <PasswordField
        name="password"
        label="密码"
        placeholder="输入密码"
        autoComplete={isRegister ? "new-password" : "current-password"}
        error={errors.password}
      />
      {isRegister && (
        <PasswordField
          name="confirmPassword"
          label="确认密码"
          placeholder="再次输入密码"
          autoComplete="new-password"
          error={errors.confirmPassword}
        />
      )}

      {!isRegister && (
        <label className="auth-remember">
          <input type="checkbox" name="rememberMe" value="true" />
          <span>7 天免登录</span>
        </label>
      )}

      <button className="auth-submit" type="submit" disabled={isRegistering}>
        {isRegistering ? "注册中…" : action}
      </button>
      <p
        className={`auth-feedback auth-status${(isRegister && status) || codeFeedback?.isError ? " auth-status-error" : ""}`}
        role="status"
        aria-live="polite"
      >
        {status || codeFeedback?.message}
      </p>
    </form>
  );
}

type AuthFieldProps = {
  name: FieldName;
  label: string;
  placeholder: string;
  autoComplete: string;
  type?: "text" | "email" | "password";
  error?: string;
  value?: string;
  onValueChange?: (value: string) => void;
  action?: ReactNode;
};

function AuthField({ name, label, placeholder, autoComplete, type = "text", error, value, onValueChange, action }: AuthFieldProps) {
  const inputId = `auth-${name}`;
  const errorId = `${inputId}-error`;

  return (
    <div className="auth-field">
      <label htmlFor={inputId}>{label}</label>
      <div className="auth-input">
        <input
          id={inputId}
          name={name}
          type={type}
          autoComplete={autoComplete}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          placeholder={placeholder}
          value={value}
          onChange={onValueChange ? (event) => onValueChange(event.currentTarget.value) : undefined}
          required
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
        />
        {action}
      </div>
      {error && (
        <p className="auth-feedback" id={errorId} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

type PasswordFieldProps = Omit<AuthFieldProps, "name" | "type" | "autoComplete" | "action"> & {
  name: "password" | "confirmPassword";
  autoComplete: "current-password" | "new-password";
};

function PasswordField(props: PasswordFieldProps) {
  const [visible, setVisible] = useState(false);
  const toggleLabel = visible ? "隐藏" : "显示";

  return (
    <AuthField
      {...props}
      type={visible ? "text" : "password"}
      action={
        <button
          className="auth-reveal"
          type="button"
          aria-label={`${toggleLabel}${props.label}`}
          aria-controls={`auth-${props.name}`}
          onClick={() => setVisible((current) => !current)}
        >
          {toggleLabel}
        </button>
      }
    />
  );
}
