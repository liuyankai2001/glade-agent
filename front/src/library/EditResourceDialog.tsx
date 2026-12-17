import { useEffect, useRef, useState } from "react";
import type { AuthClient } from "../authClient";
import { Dialog } from "../components/Dialog";
import { acceptsText, type ResourceSummary } from "../types/workspace";
import { maxPreviewBytes } from "./getResourceContent";
import { resourceChanges, ResourceUpdateError, updateResource } from "./updateResource";
import type { ResourceContent } from "./useResourceContent";

type Props = {
  resource: ResourceSummary;
  apiFetch: AuthClient["apiFetch"];
  content: ResourceContent;
  onSaved: () => void;
  onClose: (refresh: boolean) => void;
};

export function EditResourceDialog({ resource, apiFetch, content, onSaved, onClose }: Props) {
  const [name, setName] = useState(resource.name);
  const [note, setNote] = useState(resource.note ?? "");
  const [sequence, setSequence] = useState<string>();
  const [error, setError] = useState<Error>();
  const [saving, setSaving] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const showText = acceptsText(resource.category);
  const changes = resourceChanges(resource, { name, note, sequence }, content.text);
  const status = error instanceof ResourceUpdateError ? error.status : content.status;
  const stale = status === 409 || status === 404;
  const blankText = changes.sequence !== undefined && !changes.sequence.trim();
  const exceedsPreview = changes.sequence !== undefined && new TextEncoder().encode(changes.sequence).length > maxPreviewBytes;
  const ready = !saving && !stale && name.trim() && !blankText && Object.keys(changes).length > 0;

  useEffect(() => () => pending.current?.abort(), []);

  function close() {
    if (!pending.current) onClose(stale);
  }

  async function save() {
    if (!ready || pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setSaving(true);
    setError(undefined);
    try {
      await updateResource(apiFetch, resource, changes, controller.signal);
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause : new Error("保存失败，请重试。"));
      return;
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setSaving(false);
    }
    if (!controller.signal.aborted) onSaved();
  }

  return (
    <Dialog title="编辑资料" onClose={close}>
      <form className="lib-form" aria-busy={saving} onSubmit={(event) => { event.preventDefault(); void save(); }}>
        <label className="ws-field">资料名称
          <input className="ws-input" data-autofocus required value={name} disabled={saving}
            onChange={(event) => setName(event.target.value)} />
        </label>
        {showText && (content.error ? (
          <div className="lib-preview">
            <p className="ws-hint" role="alert">{content.error.message}{!stale && " 仍可修改名称和备注。"}</p>
            {!stale && content.status !== 422 && (
              <button type="button" disabled={saving} onClick={content.retry}>重新读取</button>
            )}
          </div>
        ) : content.text === undefined ? <p className="ws-hint" role="status">正在读取序列…</p> : (
          <label className="ws-field">序列
            <textarea className="ws-input lib-text" rows={6} aria-label="序列" autoComplete="off"
              spellCheck={false} autoCapitalize="off" disabled={saving} value={sequence ?? content.text}
              onChange={(event) => setSequence(event.target.value)} />
          </label>
        ))}
        {blankText && <p className="ws-error" role="alert">序列不能为空。</p>}
        {exceedsPreview && <p className="ws-hint" role="status">正文超过 10 KB，保存后将无法预览或在线编辑正文。</p>}
        <label className="ws-field">备注（选填）
          <textarea className="ws-input" rows={2} placeholder="补充来源或用途" value={note} disabled={saving}
            onChange={(event) => setNote(event.target.value)} />
        </label>
        {error && <p className="ws-error" role="alert">{error.message}</p>}
        {stale && <p className="ws-hint">修改尚未保存。请先复制需要保留的内容，关闭后列表会自动刷新。</p>}
        <footer className="ws-actions">
          <button type="button" className="ws-outline" onClick={close} disabled={saving}>取消</button>
          <button type="submit" className="ws-primary" disabled={!ready}>{saving ? "保存中…" : "保存"}</button>
        </footer>
      </form>
    </Dialog>
  );
}
