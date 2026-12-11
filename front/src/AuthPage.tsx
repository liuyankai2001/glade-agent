import { useState, type FormEvent, type MouseEvent, type ReactNode } from "react";
import { readAuthSession, useRegisterEmailCode, writeAuthSession } from "./useRegisterEmailCode";

const authLabels = {
  login: "登录",
  register: "注册",
} as const;

type AuthMode = keyof typeof authLabels;
type FieldName = "username" | "email" | "emailCode" | "password" | "confirmPassword";
type FieldErrors = Partial<Record<FieldName, string>>;

const robotUrl = `${import.meta.env.BASE_URL}glade-robot.webp`;
const authModeKey = "glade.auth.mode";

export function AuthPage() {
  const [mode, setMode] = useState<AuthMode>(() =>
    readAuthSession(authModeKey) === "register" ? "register" : "login",
  );
  const emailCode = useRegisterEmailCode();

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

        <div className="auth-tabs" role="group" aria-label="账户操作">
          {(["login", "register"] as const).map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={mode === option}
              onClick={() => changeMode(option)}
            >
              {authLabels[option]}
            </button>
          ))}
        </div>

        <AuthForm key={mode} mode={mode} emailCode={emailCode} />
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

function AuthForm({ mode, emailCode }: { mode: AuthMode; emailCode: ReturnType<typeof useRegisterEmailCode> }) {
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

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const { elements } = event.currentTarget;
    const username = elements.namedItem("username") as HTMLInputElement;
    const password = elements.namedItem("password") as HTMLInputElement;
    const confirmation = elements.namedItem("confirmPassword") as HTMLInputElement | null;
    const next: FieldErrors = {};

    if (!username.value.trim()) {
      next.username = "请输入用户名。";
    }

    if (isRegister) {
      const email = elements.namedItem("email") as HTMLInputElement;
      const emailCode = elements.namedItem("emailCode") as HTMLInputElement;
      const emailError = getEmailError(email);

      if (emailError) {
        next.email = emailError;
      }
      if (!emailCode.value.trim()) {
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

    setStatus(`${action}服务尚未接入。`);
  }

  return (
    <form
      className="auth-form"
      aria-label={action}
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
                disabled={emailCode.isSending || emailCode.secondsRemaining > 0}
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

      <button className="auth-submit" type="submit">{action}</button>
      <p
        className={`auth-feedback auth-status${codeFeedback?.isError ? " auth-status-error" : ""}`}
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
