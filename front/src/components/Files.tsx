import { ChevronRight, FileText, Search, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { LibraryTabs } from "../library/LibraryTabs";
import {
  formatSize, libraryItems, type Attachment, type LibrarySource, type ProjectSlot, type ResourceLibraries,
} from "../types/workspace";

export function LocalFile({ onPick, label = "本地上传", className = "ws-outline" }: {
  onPick: (file: File) => void;
  label?: string;
  className?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <input type="file" hidden ref={input} aria-label={label} onChange={(event) => {
        const file = event.target.files?.[0];
        if (file) onPick(file);
        event.target.value = "";
      }} />
      <button className={className} type="button" onClick={() => input.current?.click()}>
        <Upload />{label}
      </button>
    </>
  );
}

export function LibraryChoices({ libraries, category, onChoose }: {
  libraries: ResourceLibraries;
  category?: ProjectSlot;
  onChoose: (item: Attachment) => void;
}) {
  const [source, setSource] = useState<LibrarySource>("personal");
  return (
    <LibraryTabs source={source} onChange={setSource}>
      <FileChoices key={source} items={libraryItems(libraries, source, category)}
        empty={source === "system" ? "暂无系统资料" : category ? "该分类还没有资料，可以从本地选择文件。" : "暂无个人资料"}
        onChoose={onChoose} />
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
