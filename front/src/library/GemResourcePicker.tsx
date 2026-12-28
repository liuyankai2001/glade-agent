import { ArrowLeft, ChevronRight, FileText, Search } from "lucide-react";
import { useState } from "react";
import type { AuthClient } from "../authClient";
import { Dialog } from "../components/Dialog";
import { fileSelectionError, formatSize, type GemBuildField, type LibrarySource, type ResourceSummary } from "../types/workspace";
import { LibraryTabs } from "./LibraryTabs";
import { useResourceList } from "./useResourceList";

type Props = {
  apiFetch: AuthClient["apiFetch"];
  field: GemBuildField;
  initialSource: LibrarySource;
  onChoose: (item: ResourceSummary) => void;
  onBack: () => void;
};

export function GemResourcePicker({ apiFetch, field, initialSource, onChoose, onBack }: Props) {
  const [source, setSource] = useState(initialSource);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const { results, loading, error, reload } = useResourceList(apiFetch, {
    source, category: field.category, q: query, sort: "updated_desc", page, pageSize: 20,
  }, query && page === 1 ? 250 : 0);
  const items = results?.items.filter((item) => !fileSelectionError(item, field.extension));
  const more = results && results.page * results.pageSize < results.total;

  return (
    <Dialog title={"选择" + field.label} onClose={onBack}>
      <LibraryTabs source={source} onChange={(next) => { setSource(next); setQuery(""); setPage(1); }}>
        <div className="ws-choices">
          <label className="ws-search">
            <Search />
            <input type="search" placeholder="搜索资料名称或文件名" aria-label="搜索可选资料" value={query}
              onChange={(event) => { setQuery(event.target.value); setPage(1); }} />
          </label>
          {items?.map((item) => (
            <button className="ws-pick" key={item.id} type="button" onClick={() => onChoose(item)}>
              <FileText />
              <span className="ws-copy">
                <strong>{item.name}</strong>
                <small>{item.filename} · {formatSize(item.sizeBytes)}</small>
              </span>
              <ChevronRight />
            </button>
          ))}
          {loading && <p className="ws-hint" role="status">正在加载资料…</p>}
          {error ? (
            <>
              <p role="alert" className="ws-error">{error}</p>
              <button className="ws-outline" type="button" onClick={reload}>重试</button>
            </>
          ) : !loading && (
            <>
              {!items?.length && <p className="ws-hint">当前{more ? "页" : ""}没有可选的 {field.extension} 文件。</p>}
              {more && <button className="ws-outline" type="button" onClick={() => setPage(page + 1)}>加载更多</button>}
            </>
          )}
        </div>
      </LibraryTabs>
      <footer className="ws-actions">
        <button className="ws-outline" type="button" onClick={onBack}><ArrowLeft />返回</button>
      </footer>
    </Dialog>
  );
}
