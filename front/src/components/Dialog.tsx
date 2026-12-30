import { X } from "lucide-react";
import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";

type DialogProps = {
  title: ReactNode;
  onClose: () => void;
  children: ReactNode;
  busy?: boolean;
  variant?: "center" | "drawer" | "navigation";
};

export function Dialog({ title, children, onClose, variant = "center", busy = false }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useLayoutEffect(() => {
    const element = ref.current!;
    element.showModal();
    element.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    return () => element.close();
  }, []);

  return (
    <dialog
      ref={ref}
      className={`ws-dialog ws-${variant}`}
      aria-labelledby={titleId}
      aria-busy={busy || undefined}
      onCancel={(event) => { event.stopPropagation(); event.preventDefault(); if (!busy) onClose(); }}
      onClick={(event) => { if (!busy && event.target === event.currentTarget) onClose(); }}
    >
      <div className="ws-dialog-body">
        <header className="ws-row ws-spread">
          <h2 id={titleId}>{title}</h2>
          <button className="ws-icon" type="button" disabled={busy} onClick={onClose} aria-label="关闭"><X /></button>
        </header>
        {children}
      </div>
    </dialog>
  );
}

export function ConfirmDialog({ title, children, onClose, onConfirm, confirmLabel, pendingLabel, dismissLabel = "取消" }: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  onConfirm: (signal: AbortSignal) => void | Promise<void>;
  confirmLabel: string;
  pendingLabel: string;
  dismissLabel?: string;
}) {
  const pending = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useLayoutEffect(() => () => pending.current?.abort(), []);

  async function confirm() {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError("");
    try {
      await onConfirm(controller.signal);
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "操作失败，请重试。");
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return (
    <Dialog title={title} onClose={onClose} busy={busy}>
      {children}
      {error && <p className="ws-error" role="alert">{error}</p>}
      <footer className="ws-actions">
        <button type="button" className="ws-outline" data-autofocus disabled={busy} onClick={onClose}>{dismissLabel}</button>
        <button type="button" className="ws-primary ws-destructive" disabled={busy} onClick={confirm}>
          {busy ? pendingLabel : confirmLabel}
        </button>
      </footer>
    </Dialog>
  );
}
