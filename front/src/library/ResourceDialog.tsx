import { ClipboardPaste, FileText, Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { AuthClient } from "../authClient";
import { Dialog } from "../components/Dialog";
import { acceptsText, categories, categoryPath, formatSize, localId, type Category, type Resource } from "../types/workspace";
import { uploadResource } from "./uploadResource";

type Props = {
  apiFetch: AuthClient["apiFetch"];
  category: Category;
  onSave: (resource: Resource) => void;
  onClose: () => void;
};

export function ResourceDialog({ apiFetch, category, onSave, onClose }: Props) {
  const canPaste = acceptsText(category);
  const [paste, setPaste] = useState(canPaste);
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState(false);
  const request = useRef<AbortController | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const sequenceName = category === "protein" ? categories[category] : categories[category].replace(/库$/, "") + "序列";
  const title = canPaste ? "添加" + sequenceName : "上传资料";
  const ready = name.trim() && (paste ? text.trim() : file);

  useEffect(() => () => request.current?.abort(), []);

  function choose(files: FileList | null) {
    if (uploading || !files?.length) return;
    if (files.length > 1 || files[0].size === 0) {
      setError(files.length > 1 ? "请一次选择一个文件。" : "所选文件为空，请重新选择。");
      setFile(null);
      return;
    }
    const next = files[0];
    if (!name.trim() || name === file?.name) setName(next.name);
    setFile(next);
    setError("");
  }

  async function save() {
    if (!ready || request.current) return;
    const content = paste ? new File([text], name.trim() + ".txt", { type: "text/plain" }) : file;
    if (!content) return;
    const draft = { name: name.trim(), category, file: content, note: note.trim() };
    const controller = new AbortController();
    request.current = controller;
    setUploading(true);
    setError("");
    try {
      await uploadResource(apiFetch, draft, controller.signal);
      if (controller.signal.aborted) return;
    } catch (cause) {
      if (!controller.signal.aborted) {
        setError(cause instanceof Error ? cause.message : "资料上传失败，请稍后重试。");
      }
      return;
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setUploading(false);
    }
    onSave({ ...draft, id: localId(), updatedAt: Date.now(), pasted: paste });
  }

  return (
    <Dialog title={title} onClose={onClose}>
      <form className="lib-form" aria-busy={uploading} onSubmit={(event) => { event.preventDefault(); void save(); }}>
        {!canPaste && <p className="ws-hint">{categoryPath(category)}</p>}
        {canPaste && (
          <div className="lib-methods" role="group" aria-label="添加方式">
            <button type="button" disabled={uploading} aria-pressed={paste} onClick={() => { setPaste(true); setError(""); }}><ClipboardPaste />粘贴序列</button>
            <button type="button" disabled={uploading} aria-pressed={!paste} onClick={() => { setPaste(false); setError(""); }}><Upload />上传文件</button>
          </div>
        )}
        <label className="ws-field">{canPaste ? "名称" : "资料名称"}
          <input className="ws-input" data-autofocus value={name} required disabled={uploading}
            placeholder={paste ? "给这条序列起个名字" : "使用文件名或自定义名称"}
            onChange={(event) => setName(event.target.value)} />
        </label>
        {paste ? (
          <label className="ws-field">序列
            <textarea className="ws-input lib-text" rows={6} aria-label="序列" placeholder="在这里粘贴序列，支持多行"
              autoComplete="off" spellCheck={false} autoCapitalize="off" value={text} required disabled={uploading}
              onChange={(event) => setText(event.target.value)} />
          </label>
        ) : (
          <>
            <input hidden type="file" disabled={uploading} ref={input} aria-label="选择资料文件" onChange={(event) => {
              choose(event.target.files);
              event.target.value = "";
            }} />
            <button type="button" disabled={uploading} className="lib-drop" onClick={() => input.current?.click()}
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => { event.preventDefault(); choose(event.dataTransfer.files); }}>
              {file ? <FileText /> : <Upload />}
              <span>{file?.name ?? "拖放文件到此处，或点击选择"}</span>
              <small>{file ? formatSize(file.size) + (uploading ? "" : " · 重新选择") : "一次选择一个文件"}</small>
            </button>
          </>
        )}
        <label className="ws-field">备注（选填）
          <textarea className="ws-input" rows={2} placeholder="补充来源或用途" value={note} disabled={uploading}
            onChange={(event) => setNote(event.target.value)} />
        </label>
        {error && <p className="ws-error" role="alert">{error}</p>}
        <footer className="ws-actions">
          <button className="ws-outline" type="button" onClick={onClose}>{uploading ? "停止等待" : "取消"}</button>
          <button className="ws-primary" type="submit" disabled={!ready || uploading}>
            {uploading ? "上传中…" : paste ? "保存" : "上传"}
          </button>
        </footer>
      </form>
    </Dialog>
  );
}

export function RenameDialog({ resource, onClose, onSave }: {
  resource: Resource;
  onClose: () => void;
  onSave: (resource: Resource) => void;
}) {
  const [name, setName] = useState(resource.name);
  return (
    <Dialog title="重命名" onClose={onClose}>
      <form onSubmit={(event) => {
        event.preventDefault();
        if (name.trim()) onSave({ ...resource, name: name.trim(), updatedAt: Date.now() });
      }}>
        <label className="ws-field">资料名称
          <input className="ws-input" data-autofocus required value={name}
            onFocus={(event) => event.target.select()} onChange={(event) => setName(event.target.value)} />
        </label>
        <footer className="ws-actions">
          <button type="button" className="ws-outline" onClick={onClose}>取消</button>
          <button type="submit" className="ws-primary" disabled={!name.trim() || name.trim() === resource.name}>保存</button>
        </footer>
      </form>
    </Dialog>
  );
}
