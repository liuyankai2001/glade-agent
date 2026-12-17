import { Copy, Download, Ellipsis, FileJson, FileText, Pencil, Trash2 } from "lucide-react";
import { Menu } from "../components/Menu";
import { formatSize, resourceOrigin, type LibraryItem, type LibrarySource } from "../types/workspace";
import type { ResourceAction } from "./ResourceDetail";

const dateLabel = new Intl.DateTimeFormat("zh-CN", {
  month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false,
});

export function ResourceList({ rows, grid, source, showOrigin, downloading, copying, onAction }: {
  rows: LibraryItem[];
  grid: boolean;
  source: LibrarySource;
  showOrigin: boolean;
  downloading: ReadonlySet<LibraryItem["id"]>;
  copying: ReadonlySet<number>;
  onAction: (item: LibraryItem, action: ResourceAction) => void;
}) {
  return (
    <div className={`${grid ? "lib-grid" : "lib-list"}${showOrigin ? " lib-with-origin" : ""}`}>
      {!grid && (
        <div className="lib-columns lib-head">
          <span>资料名称</span>{showOrigin && <span className="lib-origin">来源</span>}
          <span>更新时间</span><span className="lib-op">操作</span>
        </div>
      )}
      {rows.map((item) => {
        const inspect = () => onAction(item, "detail");
        const origin = showOrigin ? resourceOrigin(item, source) : "";
        const local = "file" in item;
        const filename = local ? item.file.name : item.filename;
        const size = local ? item.file.size : item.sizeBytes;
        const busy = downloading.has(item.id);
        const copyPending = !local && copying.has(item.id);
        return (
          <article key={item.id} className="lib-columns lib-item" onClick={(event) => {
            if (!(event.target as HTMLElement).closest("button")) inspect();
          }}>
            <button className="lib-file" title={item.name} onClick={inspect}>
              <span className="ws-symbol">{filename.toLowerCase().endsWith(".json") ? <FileJson /> : <FileText />}</span>
              <span className="ws-copy">
                <strong>{item.name}</strong>
                <small>{local && item.pasted ? "粘贴录入" : filename} · {formatSize(size)}</small>
                {showOrigin && !grid && <small className="lib-mobile-origin">{origin}</small>}
              </span>
            </button>
            {showOrigin && !grid && <span className="lib-origin">{origin}</span>}
            <time dateTime={new Date(item.updatedAt).toISOString()}>
              {grid && <span>{origin || "更新时间"}</span>}{dateLabel.format(item.updatedAt)}
            </time>
            <Menu label={item.name + " 的更多操作"} trigger={<Ellipsis />} align="right" className="ws-icon lib-op">
              <button onClick={inspect}><FileText />查看详情</button>
              <button disabled={busy} onClick={() => onAction(item, "download")}>
                <Download />{busy ? "下载中…" : "下载"}
              </button>
              {source === "system" ? (
                <button disabled={copyPending} onClick={() => onAction(item, "copy")}>
                  <Copy />{copyPending ? "复制中…" : "复制到我的资料库"}
                </button>
              ) : (
                <>
                  <button onClick={() => onAction(item, local ? "rename" : "edit")}><Pencil />{local ? "重命名" : "编辑"}</button>
                  <hr />
                  <button className="ws-danger" onClick={() => onAction(item, "delete")}><Trash2 />删除</button>
                </>
              )}
            </Menu>
          </article>
        );
      })}
    </div>
  );
}
