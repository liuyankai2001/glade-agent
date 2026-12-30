import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";

export function Menu({ label, trigger, children, align = "left", className = "ws-icon" }: {
  label: string;
  trigger: ReactNode;
  children: ReactNode;
  align?: "left" | "right";
  className?: string;
}) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);

  useLayoutEffect(() => {
    if (!open) return;
    const anchor = button.current!;
    const box = panel.current!;
    const rect = anchor.getBoundingClientRect();
    const x = align === "right" ? rect.right - box.offsetWidth : rect.left;
    const y = rect.bottom + box.offsetHeight + 12 > window.innerHeight
      ? rect.top - box.offsetHeight - 6 : rect.bottom + 6;
    box.style.left = Math.max(8, Math.min(x, window.innerWidth - box.offsetWidth - 8)) + "px";
    box.style.top = Math.max(8, y) + "px";
    box.querySelector("button")?.focus({ preventScroll: true });

    function outside(event: Event) {
      const node = event.target as Node;
      if (!anchor.contains(node) && !box.contains(node)) setOpen(false);
    }
    function close() { setOpen(false); }
    function onScroll() {
      // 打开菜单前的滚动事件可能延迟到达，按钮位置未变时保留菜单。
      const current = anchor.getBoundingClientRect();
      if (current.top !== rect.top || current.left !== rect.left) close();
    }
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        close();
        anchor.focus();
      }
    }
    document.addEventListener("keydown", escape);
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    document.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("keydown", escape);
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", close);
    };
  }, [open, align]);

  return (
    <>
      <button ref={button} type="button" className={className} aria-label={label}
        aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(!open)}>
        {trigger}
      </button>
      {open && (
        <div id={id} ref={panel} className="ws-menu" role="group" aria-label={label}
          onClick={(event) => {
            event.stopPropagation();
            if ((event.target as HTMLElement).closest("button")) {
              button.current?.focus();
              setOpen(false);
            }
          }}>
          {children}
        </div>
      )}
    </>
  );
}
