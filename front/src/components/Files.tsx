import { ChevronRight, FileText, Search, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { LibraryTabs } from "../library/LibraryTabs";
import {
  formatSize, libraryItems, type Attachment, type Category, type LibrarySource, type ResourceLibraries,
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
  const matches = items.filter(({ name, file }) =>
    (name + " " + file.name).toLowerCase().includes(query.trim().toLowerCase()));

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
        <button className="ws-pick" key={index} type="button" onClick={() => onChoose(item)}>
          <FileText />
          <span className="ws-copy">
            <strong>{item.name}</strong>
            <small>{item.file.name} · {formatSize(item.file.size)}</small>
          </span>
          <ChevronRight />
        </button>
      ))}
      {limit < matches.length && <button className="ws-outline" onClick={() => setLimit(limit + 20)}>加载更多</button>}
    </div>
  );
}
