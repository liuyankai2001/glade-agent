import { useId, type ReactNode } from "react";
import type { LibrarySource } from "../types/workspace";

const sources = [
  { key: "personal", label: "我的资料库" },
  { key: "system", label: "系统资料库" },
] as const;

export function LibraryTabs({ source, onChange, children }: {
  source: LibrarySource;
  onChange: (next: LibrarySource) => void;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <>
      <div className="ws-library-tabs" role="tablist" aria-label="资料来源">
        {sources.map(({ key, label }, index) => (
          <button key={key} id={id + key} type="button" role="tab" aria-controls={id}
            aria-selected={source === key} tabIndex={source === key ? 0 : -1}
            onClick={() => { if (source !== key) onChange(key); }}
            onKeyDown={(event) => {
              const pressed = event.key;
              if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(pressed)) return;
              event.preventDefault();
              const target = pressed === "Home" ? 0 : pressed === "End" ? sources.length - 1
                : (index + (pressed === "ArrowLeft" ? -1 : 1) + sources.length) % sources.length;
              const next = sources[target].key;
              document.getElementById(id + next)?.focus();
              if (next !== source) onChange(next);
            }}>
            {label}
          </button>
        ))}
      </div>
      <div className="ws-library-panel" role="tabpanel" id={id} aria-labelledby={id + source}>
        {children}
      </div>
    </>
  );
}
