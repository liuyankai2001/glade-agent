import { ChevronRight, FileText, Search, Upload } from "lucide-react";
import { useRef, useState } from "react";
import type { AuthClient } from "../authClient";
import { LibraryTabs } from "../library/LibraryTabs";
import { useResourceList } from "../library/useResourceList";
import {
  attachmentFilename, fileSelectionError, formatSize, libraryItems,
  type Attachment, type Category, type LibrarySource, type ResourceLibraries, type ResourceSummary,
} from "../types/workspace";

export function LocalFile({ onPick, label = "本地上传", className = "ws-outline", accept, ariaLabel }: {
  onPick: (file: File) => void;
  label?: string;
  className?: string;
  accept?: string;
  ariaLabel?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <input type="file" hidden ref={input} accept={accept} aria-label={ariaLabel ?? label} onChange={(event) => {
        const file = event.target.files?.[0];
        if (file) onPick(file);
        event.target.value = "";
      }} />
      <button className={className} type="button" aria-label={ariaLabel} onClick={() => input.current?.click()}>
        <Upload />{label}
      </button>
    </>
  );
}

function FileChoice({ item, onClick }: { item: Attachment; onClick: () => void }) {
  const size = "file" in item ? item.file.size : item.sizeBytes;
  return (
    <button className="ws-pick" type="button" onClick={onClick}>
      <FileText />
      <span className="ws-copy">
        <strong>{item.name}</strong>
        <small>{attachmentFilename(item)} · {formatSize(size)}</small>
      </span>
      <ChevronRight />
    </button>
  );
}

export function ResourceChoices({ apiFetch, category, extension, initialSource = "personal", onChoose }: {
  apiFetch: AuthClient["apiFetch"];
  category: Category;
  extension?: string;
  initialSource?: LibrarySource;
  onChoose: (item: ResourceSummary) => void;
}) {
  const [source, setSource] = useState(initialSource);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const { results, loading, error, reload } = useResourceList(apiFetch, {
    source, category, q: query, sort: "updated_desc", page, pageSize: 20,
  }, query && page === 1 ? 250 : 0);
  const items = extension ? results?.items.filter((item) => !fileSelectionError(item, extension)) : results?.items;
  const more = results && results.page * results.pageSize < results.total;
  const empty = extension ? `当前${more ? "页" : ""}没有可选的 ${extension} 文件。`
    : query.trim() ? "没有匹配的资料" : "该分类还没有资料，可以从本地选择文件。";

  return (
    <LibraryTabs source={source} onChange={(next) => { setSource(next); setQuery(""); setPage(1); }}>
      <div className="ws-choices">
        <label className="ws-search">
          <Search />
          <input type="search" placeholder="搜索资料名称或文件名" aria-label="搜索可选资料" value={query}
            onChange={(event) => { setQuery(event.target.value); setPage(1); }} />
        </label>
        {items?.map((item) => (
          <FileChoice key={item.id} item={item} onClick={() => onChoose(item)} />
        ))}
        {loading && <p className="ws-hint" role="status">正在加载资料…</p>}
        {error ? (
          <>
            <p role="alert" className="ws-error">{error}</p>
            <button className="ws-outline" type="button" onClick={reload}>重试</button>
          </>
        ) : !loading && (
          <>
            {!items?.length && <p className="ws-hint">{empty}</p>}
            {more && <button className="ws-outline" type="button" onClick={() => setPage(page + 1)}>加载更多</button>}
          </>
        )}
      </div>
    </LibraryTabs>
  );
}

export function LibraryChoices({ libraries, category, extension, initialSource = "personal", onChoose }: {
  libraries: ResourceLibraries;
  category?: Category;
  extension?: string;
  initialSource?: LibrarySource;
  onChoose: (item: Attachment, source: LibrarySource) => void;
}) {
  const [source, setSource] = useState<LibrarySource>(initialSource);
  const items = libraryItems(libraries, source, category, extension);
  const empty = source === "system" ? "暂无系统资料" : category ? "该分类还没有资料，可以从本地选择文件。" : "暂无个人资料";
  return (
    <LibraryTabs source={source} onChange={setSource}>
      <FileChoices key={source} items={items}
        empty={extension && libraries[source].length ? "当前分类没有可选的 " + extension + " 文件。" : empty}
        onChoose={(item) => onChoose(item, source)} />
    </LibraryTabs>
  );
}

export function FileChoices({ items, onChoose, empty = "暂无可选资料" }: {
  items: readonly Attachment[];
  onChoose: (item: Attachment) => void;
  empty?: string;
}) {
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(20);
  const matches = items.filter((item) =>
    (item.name + " " + attachmentFilename(item)).toLowerCase().includes(query.trim().toLowerCase()));

  return (
    <div className="ws-choices">
      {items.length > 0 && (
        <label className="ws-search">
          <Search />
          <input type="search" placeholder="搜索资料名称或文件名" aria-label="搜索可选资料"
            value={query} onChange={(event) => { setQuery(event.target.value); setLimit(20); }} />
        </label>
      )}
      {matches.length === 0 && <p className="ws-hint">{query ? "没有匹配的资料" : empty}</p>}
      {matches.slice(0, limit).map((item, index) => (
        <FileChoice key={index} item={item} onClick={() => onChoose(item)} />
      ))}
      {limit < matches.length && <button className="ws-outline" onClick={() => setLimit(limit + 20)}>加载更多</button>}
    </div>
  );
}
