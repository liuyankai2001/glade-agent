import { Copy, Download, FileText, FolderPlus, TextSelect, Trash2 } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { Dialog } from "../components/Dialog";
import { acceptsText, categoryPath, formatSize, resourceOrigin, type LibraryItem, type LibrarySource } from "../types/workspace";
import type { ResourceContent } from "./useResourceContent";

export type ResourceAction = "detail" | "edit" | "rename" | "delete" | "download" | "copy" | "use";

type PreviewProps = {
  content: ResourceContent;
  onRefresh: () => void;
};

function TextPreview({ content, onRefresh }: PreviewProps) {
  const { text, error, status, retry } = content;
  const [expanded, setExpanded] = useState(false);
  const [long, setLong] = useState(false);
  const body = useRef<HTMLPreElement>(null);

  useLayoutEffect(() => {
    const el = body.current;
    if (!el || expanded) return;
    const measure = () => setLong(el.scrollHeight > el.clientHeight + 1);
    measure();
    const watcher = new ResizeObserver(measure);
    watcher.observe(el);
    return () => watcher.disconnect();
  }, [text, expanded]);

  function selectText() {
    if (!body.current) return;
    setExpanded(true);
    const range = document.createRange();
    range.selectNodeContents(body.current);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  }

  return (
    <section className="lib-preview">
      <div className="ws-row ws-spread">
        <h3>序列内容</h3>
        {text && <button onClick={selectText}><TextSelect />全选</button>}
      </div>
      {error ? (
        <>
          <p className={status === 422 ? "ws-hint" : "ws-error"} role="alert">{error.message}</p>
          {status === 404 || status === 409 ? (
            <button type="button" onClick={onRefresh}>刷新列表</button>
          ) : status !== 422 && (
            <button type="button" onClick={retry}>重试</button>
          )}
        </>
      ) : text === undefined ? <p role="status">正在读取…</p>
        : text === "" ? <p className="ws-hint">文件内容为空。</p>
        : <pre className={expanded ? "" : "folded"} ref={body}>{text}</pre>}
      {long && (
        <button aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? "收起" : "展开全文"}
        </button>
      )}
    </section>
  );
}

export function ResourceDetail({ resource, content, source, downloading, copying, actionError, onClose, onAction, onRefresh }: PreviewProps & {
  resource: LibraryItem;
  source: LibrarySource;
  downloading: boolean;
  copying: boolean;
  actionError?: { message: string; stale: boolean };
  onClose: () => void;
  onAction: (action: ResourceAction) => void;
}) {
  const showText = acceptsText(resource.category);
  const model = resource.category === "gem";
  const local = "file" in resource;
  const filename = local ? (resource.pasted ? "粘贴录入" : resource.file.name) : resource.filename;
  const size = local ? resource.file.size : resource.sizeBytes;
  const unavailable = local ? {} : { disabled: true, title: "服务器资料暂不支持此操作" };
  return (
    <Dialog variant="drawer" title={model ? "模型详情" : showText ? "序列详情" : "资料详情"} onClose={onClose}>
      <div className="ws-row lib-info">
        <span className="ws-symbol"><FileText /></span>
        <div><strong>{resource.name}</strong><small>{filename} · {formatSize(size)}</small></div>
      </div>
      {showText && (
        <TextPreview key={local ? `local-${resource.id}-${resource.updatedAt}` : `${resource.id}-${resource.fileId}`}
          content={content} onRefresh={onRefresh} />
      )}
      <dl className="lib-fields">
        {(source === "system" || model) && <>
          <dt>资料来源</dt><dd>{resourceOrigin(resource, source)}{source === "system" && " · 只读"}</dd>
        </>}
        <dt>所属分类</dt><dd>{categoryPath(resource.category)}</dd>
        <dt>更新时间</dt><dd>{new Date(resource.updatedAt).toLocaleString("zh-CN", { hour12: false })}</dd>
        <dt>备注</dt><dd>{resource.note?.trim() ? resource.note : "未填写"}</dd>
      </dl>
      {model && source === "personal" && (
        <button {...unavailable} className="ws-outline lib-use-gem" onClick={() => onAction("use")}><FolderPlus />用于新项目</button>
      )}
      {actionError && <p className="ws-error" role="alert">{actionError.message}</p>}
      <footer className="ws-actions">
        {source === "personal" && (
          <button className="ws-danger" onClick={() => onAction("delete")}><Trash2 />删除</button>
        )}
        {actionError?.stale ? (
          <button className="ws-outline" onClick={onRefresh}>刷新列表</button>
        ) : (
          <button className="ws-outline" disabled={downloading} onClick={() => onAction("download")}>
            <Download />{downloading ? "下载中…" : "下载"}
          </button>
        )}
        {source === "system" ? (
          <button disabled={copying || actionError?.stale} className="ws-primary" onClick={() => onAction("copy")}>
            <Copy />{copying ? "复制中…" : "复制到我的资料库"}
          </button>
        ) : (
          <button className="ws-outline" onClick={() => onAction(local ? "rename" : "edit")}>
            {local ? "重命名" : "编辑"}
          </button>
        )}
      </footer>
    </Dialog>
  );
}
