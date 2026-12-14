import { X } from "lucide-react";
import { useId, useLayoutEffect, useRef, type ReactNode } from "react";

type DialogProps = {
  title: string;
  onClose: () => void;
  children: ReactNode;
  variant?: "center" | "drawer" | "navigation";
};

export function Dialog({ title, children, onClose, variant = "center" }: DialogProps) {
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
      onCancel={(event) => { event.stopPropagation(); event.preventDefault(); onClose(); }}
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      <div className="ws-dialog-body">
        <header className="ws-row ws-spread">
          <h2 id={titleId}>{title}</h2>
          <button className="ws-icon" type="button" onClick={onClose} aria-label="关闭"><X /></button>
        </header>
        {children}
      </div>
    </dialog>
  );
}

export function ConfirmDialog({ title, children, onClose, onConfirm, confirmLabel }: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  onConfirm: () => void;
  confirmLabel: string;
}) {
  return (
    <Dialog title={title} onClose={onClose}>
      {children}
      <footer className="ws-actions">
        <button type="button" className="ws-outline" data-autofocus onClick={onClose}>取消</button>
        <button type="button" className="ws-primary ws-destructive" onClick={onConfirm}>{confirmLabel}</button>
      </footer>
    </Dialog>
  );
}
