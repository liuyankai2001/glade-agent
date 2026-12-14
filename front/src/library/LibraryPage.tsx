import {
  Activity, ArrowDownAZ, ArrowDownWideNarrow, ArrowLeft, ArrowUpWideNarrow, Blocks, Box, Check,
  ChevronDown, ChevronRight, CircleDashed, Dna, FlaskConical, FolderOpen, LayoutGrid,
  Library, List, LockKeyhole, Plus, Search, SearchX, Trash2, Upload,
} from "lucide-react";
import { useMemo, useState } from "react";
import { ConfirmDialog } from "../components/Dialog";
import { Menu } from "../components/Menu";
import { Shell, type Account } from "../components/Shell";
import {
  acceptsText, categories, categoryPath, isPart, mainCategories, partCategories,
  type Category, type Resource,
} from "../types/workspace";
import { ResourceDetail, type ResourceAction } from "./ResourceDetail";
import { RenameDialog, ResourceDialog } from "./ResourceDialog";
import { ResourceList } from "./ResourceList";
import "./library.css";

const symbols = { gem: Box, medium: FlaskConical, genome: Dna, protein: Activity };
const sorts = [
  { name: "最近更新", icon: ArrowDownWideNarrow },
  { name: "最早更新", icon: ArrowUpWideNarrow },
  { name: "名称排序", icon: ArrowDownAZ },
];

type Props = {
  account: Account;
  resources: Resource[];
  onSave: (item: Resource) => void;
  onDelete: (id: string) => void;
  onBack: () => void;
};

export function LibraryPage({ account, resources, onSave, onDelete, onBack }: Props) {
  const [category, setCategory] = useState<Category>("gem");
  const [parts, setParts] = useState(true);
  const [sort, setSort] = useState(0);
  const [grid, setGrid] = useState(false);
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(30);
  const [selected, setSelected] = useState<Resource>();
  const [action, setAction] = useState<ResourceAction | "add" | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [notice, setNotice] = useState("");

  const items = useMemo(() => resources.filter((item) => item.category === category), [resources, category]);
  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter(({ name, file }) => (name + " " + file.name).toLowerCase().includes(q))
      .sort((a, b) => sort === 2 ? a.name.localeCompare(b.name, "zh-CN", { numeric: true })
        : sort === 1 ? a.updatedAt - b.updatedAt : b.updatedAt - a.updatedAt);
  }, [items, query, sort]);
  const SortIcon = sorts[sort].icon;

  function changeCategory(key: Category) {
    setCategory(key);
    setQuery("");
    setLimit(30);
    setNotice("");
  }

  function close() {
    setSelected(undefined);
    setAction(null);
    setConfirming(false);
  }

  function edit(item: Resource, next: ResourceAction) {
    setSelected(item);
    if (next === "delete") setConfirming(true);
    else setAction(next);
  }

  function save(resource: Resource) {
    onSave(resource);
    setNotice(action === "replace" ? "已替换资料" : action === "rename" ? "已重命名" : "已添加资料");
    setQuery("");
    setLimit(30);
    close();
  }

  function navigation(hide: () => void) {
    function choose(key: Category) { changeCategory(key); hide(); }
    return (
      <>
        <button className="ws-nav-link" onClick={onBack}><ArrowLeft />返回首页</button>
        <h2 className="ws-nav-title">我的资料库</h2>
        {mainCategories.map((key) => {
          const Icon = symbols[key];
          return (
            <button key={key} className="ws-nav-link" aria-current={category === key ? "page" : undefined}
              onClick={() => choose(key)}><Icon />{categories[key]}</button>
          );
        })}
        <button className="ws-nav-link" aria-expanded={parts} onClick={() => setParts(!parts)}>
          <Blocks />Parts 库<span className="lib-end">{parts ? <ChevronDown /> : <ChevronRight />}</span>
        </button>
        {parts && (
          <div className="ws-branch">
            {partCategories.map((key) => (
              <button key={key} aria-current={category === key ? "page" : undefined}
                onClick={() => choose(key)}>{categories[key]}</button>
            ))}
          </div>
        )}
        <button disabled className="ws-nav-link lib-soon">
          <CircleDashed />质粒库<small className="lib-end">待上线</small>
        </button>
      </>
    );
  }

  return (
    <div className={`glade ws-library is-${category}`}>
      <Shell account={account} navigation={navigation}
        breadcrumb={<><Library />我的资料库{isPart(category) && <><ChevronRight />Parts 库</>}</>}
        actions={<small className="ws-row lib-private"><LockKeyhole />仅自己可见</small>}>
        <section className="lib-page">
          <div className="ws-row ws-spread lib-heading">
            <div className="ws-row"><h1>{categories[category]}</h1><small>{items.length} 份资料</small></div>
            <button className="ws-primary" onClick={() => { setSelected(undefined); setAction("add"); }}>
              {acceptsText(category) ? <><Plus />添加序列</> : <><Upload />上传资料</>}
            </button>
          </div>
          <div className="ws-row ws-spread lib-toolbar">
            <label className="ws-search"><Search />
              <input type="search" placeholder="搜索资料名称或文件名" aria-label="搜索资料名称或文件名"
                value={query} onChange={(event) => { setQuery(event.target.value); setLimit(30); setNotice(""); }} />
            </label>
            <div className="ws-row">
              <Menu className="lib-sort" label={"排序方式，" + sorts[sort].name} align="right"
                trigger={<><SortIcon /><span>{sorts[sort].name}</span></>}>
                {sorts.map(({ icon: Icon, name }, index) => (
                  <button key={name} onClick={() => setSort(index)}>
                    <Icon />{name}{index === sort && <Check className="lib-end" />}
                  </button>
                ))}
              </Menu>
              <div className="lib-switch" role="group" aria-label="查看方式">
                <button className="ws-icon" aria-label="列表视图" aria-pressed={!grid} onClick={() => setGrid(false)}><List /></button>
                <button className="ws-icon" aria-label="网格视图" aria-pressed={grid} onClick={() => setGrid(true)}><LayoutGrid /></button>
              </div>
            </div>
          </div>
          <div className="lib-results" key={category + "/" + query + "/" + sort}>
            {!results.length ? (
              <div className="ws-empty">
                {query ? <SearchX /> : <FolderOpen />}
                <strong>{query ? "没有匹配的资料" : "该分类暂无资料"}</strong>
                {query ? <button className="ws-outline" onClick={() => setQuery("")}>清空搜索</button>
                  : <button className="ws-outline" onClick={() => setAction("add")}>添加第一份资料</button>}
              </div>
            ) : <ResourceList rows={results.slice(0, limit)} grid={grid} onAction={edit} />}
            {limit < results.length && <button className="ws-outline lib-more" onClick={() => setLimit(limit + 30)}>加载更多</button>}
          </div>
          <small className="lib-status" role="status">{notice || (query ? "找到 " + results.length + " 份资料" : "")}</small>
        </section>
      </Shell>
      {action === "detail" && selected &&
        <ResourceDetail resource={selected} onClose={close} onAction={(next) => edit(selected, next)} />}
      {action === "rename" && selected && <RenameDialog resource={selected} onClose={close} onSave={save} />}
      {(action === "add" || action === "replace") &&
        <ResourceDialog category={category} existing={action === "replace" ? selected : undefined} onSave={save} onClose={close} />}
      {confirming && selected && (
        <ConfirmDialog title="删除这份资料？" confirmLabel="确认删除" onClose={() => {
          setConfirming(false);
          if (!action) setSelected(undefined);
        }} onConfirm={() => {
          onDelete(selected.id);
          setNotice("已删除「" + selected.name + "」");
          close();
        }}>
          <div className="ws-row lib-info lib-delete">
            <Trash2 /><div><strong>{selected.name}</strong><small>{categoryPath(category)} · {selected.file.name}</small></div>
          </div>
          <p className="ws-hint">确认后将从个人资料库移除，无法撤销。项目已保存的副本不受影响。</p>
        </ConfirmDialog>
      )}
    </div>
  );
}
