import {
  Activity, ArrowDownAZ, ArrowDownWideNarrow, ArrowLeft, ArrowUpWideNarrow, Blocks, Box, Check,
  ChevronDown, ChevronRight, CircleDashed, Dna, FlaskConical, FolderOpen, LayoutGrid,
  Layers, Library, List, LockKeyhole, Plus, Puzzle, Search, SearchX, ShieldCheck, Trash2, Upload,
} from "lucide-react";
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useNavigationType } from "react-router";
import { ConfirmDialog } from "../components/Dialog";
import { Menu } from "../components/Menu";
import { Shell, type Account } from "../components/Shell";
import { libraryUrl, type LibraryRoute } from "../router";
import {
  acceptsText, categories, categoryGroup, categoryGroups, categoryPath, mainCategories, personalCopy,
  type Category, type LibraryItem, type Resource, type ResourceLibraries, type ResourceSummary,
} from "../types/workspace";
import { copyResource, ResourceCopyError } from "./copyResource";
import { deleteResource, pageAfterDeletion } from "./deleteResource";
import { downloadResource, ResourceDownloadError, saveDownload } from "./downloadResource";
import { EditResourceDialog } from "./EditResourceDialog";
import { GemBuildDialog } from "./GemBuildDialog";
import { LibraryTabs } from "./LibraryTabs";
import { listResources, mergeResourcePage, type ResourcePage, type ResourceQuery } from "./listResources";
import { ResourceDetail, type ResourceAction } from "./ResourceDetail";
import { RenameDialog, ResourceDialog } from "./ResourceDialog";
import { ResourceList } from "./ResourceList";
import { useResourceContent } from "./useResourceContent";
import "./library.css";

const symbols = { gem: Box, medium: FlaskConical, genome: Dna, protein: Activity };
const groupSymbols = { parts: Blocks, plasmidComponents: Puzzle };
const sorts = [
  { value: "updated_desc", name: "最近更新", icon: ArrowDownWideNarrow },
  { value: "updated_asc", name: "最早更新", icon: ArrowUpWideNarrow },
  { value: "name_asc", name: "名称排序", icon: ArrowDownAZ },
] as const;

type LoadedList = { request: ResourceQuery; data: ResourcePage; firstPage: number };

function canAppend(previous: LoadedList | undefined, next: ResourceQuery): previous is LoadedList {
  return !!previous && previous.request.source === next.source && previous.request.category === next.category
    && previous.request.sort === next.sort && previous.request.q === next.q && previous.data.page + 1 === next.page;
}

function useResourceList(apiFetch: Account["apiFetch"], route: LibraryRoute) {
  const { source, category, sort, page, q } = route;
  const [revision, setRevision] = useState(0);
  const request = useMemo(() => ({ source, category, sort, page, q }), [source, category, sort, page, q, revision]);
  const [loaded, setLoaded] = useState<LoadedList>();
  const [failure, setFailure] = useState<{ request: ResourceQuery; message: string }>();

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const timer = window.setTimeout(async () => {
      try {
        const next = await listResources(apiFetch, request, signal);
        if (signal.aborted) return;
        setLoaded((previous) => {
          if (canAppend(previous, request)) {
            return { request, data: mergeResourcePage(previous.data, next), firstPage: previous.firstPage };
          }
          // 刷新或直接打开第 N 页时，只取这一页，避免按页码重复请求所有前页。
          return { request, data: next, firstPage: next.page };
        });
      } catch (cause) {
        if (!signal.aborted) {
          setFailure({ request, message: cause instanceof Error ? cause.message : "获取资料列表失败，请重试。" });
        }
      }
    }, 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [apiFetch, request]);

  const current = loaded?.request === request;
  const error = failure?.request === request ? failure.message : "";
  const visible = current || canAppend(loaded, request) ? loaded : undefined;
  const scopeTotal = loaded?.request.source === source && loaded.request.category === category
    ? loaded.data.scopeTotal : undefined;
  return {
    results: visible?.data, firstPage: visible?.firstPage ?? page, scopeTotal,
    loading: !current && !error, error, reload: () => setRevision((n) => n + 1),
  };
}

type Props = {
  route: LibraryRoute;
  account: Account;
  libraries: ResourceLibraries;
  onSave: (item: Resource) => void;
  onDelete: (id: string) => void;
  onUseGem: (item: Resource) => void;
  onBack: () => void;
};

export function LibraryPage({ route, account, libraries, onSave, onDelete, onUseGem, onBack }: Props) {
  const navigate = useNavigate();
  const navigationType = useNavigationType();
  const { results, firstPage, scopeTotal, loading, error, reload } = useResourceList(account.apiFetch, route);
  const { source, category, sort, grid, q = "" } = route;
  const system = source === "system";
  const group = categoryGroup(category);
  const [expanded, setExpanded] = useState({ parts: true, plasmidComponents: true });
  const [draft, setDraft] = useState<{ route: LibraryRoute; text: string }>();
  const query = draft?.route === route ? draft.text : q;
  const [selected, setSelected] = useState<LibraryItem>();
  const local = selected && "file" in selected ? selected : undefined;
  const [action, setAction] = useState<ResourceAction | "add" | "build" | null>(null);
  const content = useResourceContent(account.apiFetch, action === "detail" || action === "edit" ? selected : undefined);
  const [confirming, setConfirming] = useState(false);
  const [notice, setNotice] = useState("");
  const downloads = useRef(new Map<LibraryItem["id"], AbortController>());
  const [downloading, setDownloading] = useState<ReadonlySet<LibraryItem["id"]>>(new Set());
  const copies = useRef(new Map<number, AbortController>());
  const [copying, setCopying] = useState<ReadonlySet<number>>(new Set());
  const [actionError, setActionError] = useState<{ item: LibraryItem; message: string; stale: boolean }>();
  const view = useRef({ source, category, selected });

  const { icon: SortIcon, name: sortLabel } = sorts.find((item) => item.value === sort)!;

  useLayoutEffect(() => {
    view.current = { source, category, selected };
  }, [source, category, selected]);

  useEffect(() => {
    const pending = downloads.current;
    const pendingCopies = copies.current;
    return () => {
      for (const controller of pending.values()) controller.abort();
      pending.clear();
      for (const controller of pendingCopies.values()) controller.abort();
      pendingCopies.clear();
    };
  }, []);

  // 输入中的搜索词仅在当前地址有效，前进、后退和切换分类都会取消待执行的搜索。
  useEffect(() => {
    if (query === q) return;
    const timer = window.setTimeout(() => {
      void navigate(libraryUrl({ ...route, q: query, page: 1 }), { replace: true });
    }, query.trim() ? 300 : 0);
    return () => window.clearTimeout(timer);
  }, [navigate, route, query, q]);

  useEffect(() => {
    if (navigationType === "POP") {
      close();
      setNotice("");
    }
    if (group) setExpanded((old) => old[group.id] ? old : { ...old, [group.id]: true });
  }, [route, navigationType, group]);

  function changeRoute(changes: Partial<LibraryRoute>, replace = false) {
    setNotice("");
    setDraft(undefined);
    // 搜索尚在防抖时切换视图或翻页，也要从新关键词的第一页开始。
    const page = query !== q ? 1 : changes.page ?? 1;
    const url = libraryUrl({ ...route, q: query, ...changes, page });
    if (url !== libraryUrl(route)) void navigate(url, { replace });
  }

  function close() {
    setSelected(undefined);
    setAction(null);
    setConfirming(false);
    setActionError(undefined);
  }

  function refreshDetail() {
    close();
    setNotice("");
    reload();
  }

  function edit(item: LibraryItem, next: ResourceAction) {
    if (next === "download") {
      void download(item);
      return;
    }
    if (next === "delete") {
      if (system || ("fileId" in item && item.source !== "personal")) return;
      setNotice("");
      setSelected(item);
      setConfirming(true);
      return;
    }
    if (next === "detail" || (next === "edit" && !system && "fileId" in item && item.source === "personal")) {
      setNotice("");
      setSelected(item);
      setAction(next);
      return;
    }
    if (next === "copy") {
      if (!system) return;
      if ("file" in item) {
        onSave(personalCopy(item));
        setNotice("已复制「" + item.name + "」到我的资料库");
        close();
      } else {
        void copy(item);
      }
      return;
    }
    if (system || !("file" in item)) return;
    if (next === "use") {
      if (item.category === "gem") onUseGem(item);
      return;
    }
    setSelected(item);
    setAction(next);
  }

  async function copy(item: ResourceSummary) {
    const pending = copies.current;
    if (pending.has(item.id)) return;
    const controller = new AbortController();
    pending.set(item.id, controller);
    setCopying(new Set(pending.keys()));
    setActionError(undefined);
    setNotice("正在复制「" + item.name + "」…");
    try {
      await copyResource(account.apiFetch, item, controller.signal);
      if (controller.signal.aborted || view.current.category !== item.category) return;
      // 请求期间可能已打开其他详情，或切换到了个人库。
      if (view.current.selected === item) close();
      if (view.current.source === "personal") reload();
      setNotice("已复制「" + item.name + "」到我的资料库");
    } catch (cause) {
      if (controller.signal.aborted || view.current.category !== item.category) return;
      const message = cause instanceof Error ? cause.message : "资料复制失败，请稍后重试。";
      const stale = cause instanceof ResourceCopyError && (cause.status === 404 || cause.status === 409);
      if (view.current.selected === item) {
        setActionError({ item, message, stale });
        setNotice("");
      } else if (stale && view.current.source === "system") {
        reload();
        setNotice(cause.status === 409 ? "资料内容已变化，请重新选择后复制。" : message);
      } else {
        setNotice(message);
      }
    } finally {
      pending.delete(item.id);
      if (!controller.signal.aborted) setCopying(new Set(pending.keys()));
    }
  }

  async function download(item: LibraryItem) {
    const pending = downloads.current;
    if (pending.has(item.id)) return;
    const controller = new AbortController();
    pending.set(item.id, controller);
    setDownloading(new Set(pending.keys()));
    setActionError(undefined);
    setNotice("正在下载「" + item.name + "」…");
    try {
      const file = await downloadResource(account.apiFetch, item, controller.signal);
      if (controller.signal.aborted) return;
      saveDownload(file);
      setNotice("已发起下载「" + file.name + "」");
    } catch (cause) {
      if (controller.signal.aborted) return;
      const message = cause instanceof Error ? cause.message : "资料下载失败，请重试。";
      const stale = cause instanceof ResourceDownloadError && (cause.status === 404 || cause.status === 409);
      setActionError({ item, message, stale });
      if (stale && action !== "detail") {
        reload();
        setNotice(cause.status === 409 ? "资料内容已变化，请重新选择后下载。" : message);
      } else {
        setNotice(message);
      }
    } finally {
      pending.delete(item.id);
      if (!controller.signal.aborted) setDownloading(new Set(pending.keys()));
    }
  }

  async function confirmDelete(item: LibraryItem, signal: AbortSignal) {
    if (system) return;
    if ("file" in item) {
      onDelete(item.id);
      setNotice("已从本页移除「" + item.name + "」");
      close();
      return;
    }

    const result = await deleteResource(account.apiFetch, item, signal);
    if (signal.aborted) return;
    close();
    setNotice(result === "deleted" ? "已删除「" + item.name + "」" : "「" + item.name + "」已不存在或无法访问。");
    const page = results ? pageAfterDeletion(results) : route.page;
    if (page !== route.page) void navigate(libraryUrl({ ...route, page }), { replace: true });
    else reload();
  }

  function save(resource: Resource) {
    if (system) return;
    onSave(resource);
    setNotice(action === "rename" ? "已在本页重命名" : "资料上传成功！");
    // 上传接口不返回资料 ID，保留本地文件供项目选择，列表以服务端为准。
    if (action === "add") {
      setDraft(undefined);
      if (q || route.page !== 1) void navigate(libraryUrl({ ...route, q: "", page: 1 }), { replace: true });
      else reload();
    }
    close();
  }

  function navigation(hide: () => void) {
    function choose(key: Category) {
      changeRoute({ category: key, q: "" });
      hide();
    }
    return (
      <>
        <button className="ws-nav-link" onClick={onBack}><ArrowLeft />返回首页</button>
        <h2 className="ws-nav-title">资料分类</h2>
        {mainCategories.map((key) => {
          const Icon = symbols[key];
          return (
            <button key={key} className="ws-nav-link" aria-current={category === key ? "page" : undefined}
              onClick={() => choose(key)}><Icon />{categories[key]}</button>
          );
        })}
        {categoryGroups.map(({ id, label, items }) => {
          const Icon = groupSymbols[id];
          const open = expanded[id];
          return (
            <Fragment key={id}>
              <button className="ws-nav-link" aria-expanded={open}
                onClick={() => setExpanded((current) => ({ ...current, [id]: !current[id] }))}>
                <Icon />{label}<span className="lib-end">{open ? <ChevronDown /> : <ChevronRight />}</span>
              </button>
              {open && (
                <div className="ws-branch">
                  {items.map((key) => (
                    <button key={key} aria-current={category === key ? "page" : undefined}
                      onClick={() => choose(key)}>{categories[key]}</button>
                  ))}
                </div>
              )}
            </Fragment>
          );
        })}
        <button disabled className="ws-nav-link lib-soon">
          <CircleDashed />质粒库<small className="lib-end">待上线</small>
        </button>
      </>
    );
  }

  return (
    <div className={`glade ws-library is-${category}`}>
      <Shell account={account} navigation={navigation}
        footerNote={system ? "系统资料只读。" : "上传的资料和保存的修改会同步到服务器。"}
        breadcrumb={<><Library />资料库{group && <><ChevronRight />{group.label}</>}</>}
        actions={<small className="ws-row lib-private">
          {system ? <><ShieldCheck />系统预置 · 只读</> : <><LockKeyhole />仅自己可见</>}
        </small>}>
        <section className="lib-page">
          <LibraryTabs source={source} onChange={(next) => {
            close();
            changeRoute({ source: next, q: "" });
          }}>
            <div className="ws-row ws-spread lib-heading">
              <div className="ws-row"><h1>{categories[category]}</h1><small>{scopeTotal ?? "—"} 份资料</small></div>
              {!system && (category === "gem" ? (
                <div className="ws-row lib-gem-actions">
                  <button className="ws-outline" onClick={() => setAction("add")}><Upload />上传模型</button>
                  <button className="ws-primary" onClick={() => setAction("build")}><Layers />构建模型</button>
                </div>
              ) : (
                <button className="ws-primary" onClick={() => { setSelected(undefined); setAction("add"); }}>
                  {acceptsText(category) ? <><Plus />添加序列</> : <><Upload />上传资料</>}
                </button>
              ))}
            </div>
            <div className="ws-row ws-spread lib-toolbar">
              <label className="ws-search"><Search />
                <input type="search" placeholder="名称或文件名" aria-label="搜索资料名称或文件名"
                  value={query} onChange={(event) => {
                    setNotice("");
                    setDraft({ route, text: event.target.value });
                  }} />
              </label>
              <div className="ws-row">
                <Menu className="lib-sort" label={"排序方式，" + sortLabel} align="right"
                  trigger={<><SortIcon /><span>{sortLabel}</span></>}>
                  {sorts.map(({ icon: Icon, name, value }) => (
                    <button key={value} onClick={() => changeRoute({ sort: value })}>
                      <Icon />{name}{value === sort && <Check className="lib-end" />}
                    </button>
                  ))}
                </Menu>
                <div className="lib-switch" role="group" aria-label="查看方式">
                  <button className="ws-icon" aria-label="列表视图" aria-pressed={!grid} onClick={() => changeRoute({ grid: false, page: route.page }, true)}><List /></button>
                  <button className="ws-icon" aria-label="网格视图" aria-pressed={grid} onClick={() => changeRoute({ grid: true, page: route.page }, true)}><LayoutGrid /></button>
                </div>
              </div>
            </div>
            <div className="lib-results" key={source + "/" + category + "/" + q + "/" + sort} aria-busy={loading}>
              {firstPage > 1 && !loading && (
                <button className="ws-outline lib-more" onClick={() => changeRoute({ page: firstPage - 1 })}>上一页</button>
              )}
              {!results ? (
                <div className="ws-empty">
                  {error ? (
                    <>
                      <strong className="ws-error" role="alert">{error}</strong>
                      <button className="ws-outline" onClick={reload}>重试</button>
                    </>
                  ) : <strong role="status">正在加载资料…</strong>}
                </div>
              ) : !results.items.length ? (
                <div className="ws-empty">
                  {route.page > 1 ? (
                    <>
                      <FolderOpen /><strong>当前页暂无资料</strong>
                      <button className="ws-outline" onClick={() => changeRoute({ page: 1 })}>返回第一页</button>
                    </>
                  ) : q.trim() ? (
                    <>
                      <SearchX /><strong>没有匹配的资料</strong>
                      <button className="ws-outline" onClick={() => changeRoute({ q: "" }, true)}>清空搜索</button>
                    </>
                  ) : system ? (
                    <>
                      <FolderOpen /><strong>暂无系统资料</strong>
                      <small>平台发布后，资料会显示在这里。</small>
                    </>
                  ) : (
                    <>
                      <FolderOpen /><strong>该分类暂无资料</strong>
                      <button className="ws-outline" onClick={() => setAction("add")}>添加第一份资料</button>
                    </>
                  )}
                </div>
              ) : <ResourceList rows={results.items} source={source} grid={grid} showOrigin={category === "gem"}
                downloading={downloading} copying={copying} onAction={edit} />}
              {results && results.page * results.pageSize < results.total && (
                <>
                  {error && <p role="alert" className="ws-error">{error}</p>}
                  <button className="ws-outline lib-more" disabled={loading}
                    onClick={error ? reload : () => changeRoute({ page: results.page + 1 })}>
                    {loading ? "加载中…" : error ? "重试" : "加载更多"}
                  </button>
                </>
              )}
            </div>
            <small className="lib-status" role="status">{notice || (query === q && q.trim() && results ? "找到 " + results.total + " 份资料" : "")}</small>
          </LibraryTabs>
        </section>
      </Shell>
      {!system && action === "build" && <GemBuildDialog libraries={libraries} onClose={close} />}
      {action === "detail" && selected &&
        <ResourceDetail resource={selected} source={source} content={content}
          downloading={downloading.has(selected.id)} copying={"fileId" in selected && copying.has(selected.id)}
          actionError={actionError?.item === selected ? actionError : undefined}
          onClose={actionError?.item === selected && actionError.stale ? refreshDetail : close}
          onRefresh={refreshDetail} onAction={(next) => edit(selected, next)} />}
      {!system && action === "edit" && selected && "fileId" in selected && (
        <EditResourceDialog key={selected.id} resource={selected} apiFetch={account.apiFetch} content={content}
          onClose={(refresh) => { close(); if (refresh) reload(); }}
          onSaved={() => { close(); setNotice("资料修改成功！"); reload(); }} />
      )}
      {!system && action === "rename" && local && <RenameDialog resource={local} onClose={close} onSave={save} />}
      {!system && action === "add" &&
        <ResourceDialog apiFetch={account.apiFetch} category={category} onSave={save} onClose={close} />}
      {!system && confirming && selected && (
        <ConfirmDialog title="删除这份资料？" confirmLabel="确认删除" pendingLabel="删除中…"
          onConfirm={(signal) => confirmDelete(selected, signal)}
          onClose={() => {
            setConfirming(false);
            if (!action) setSelected(undefined);
          }}>
          <div className="ws-row lib-info lib-delete">
            <Trash2 />
            <div>
              <strong>{selected.name}</strong>
              <small>{categoryPath(selected.category)} · {"file" in selected ? selected.file.name : selected.filename}</small>
              {!local && <small>资料 ID {selected.id} · 更新于 {new Date(selected.updatedAt).toLocaleString("zh-CN")}</small>}
            </div>
          </div>
          <p className="ws-hint">{local
            ? "仅从当前页面移除，不会删除服务器上的资料或项目中的副本。"
            : "这份资料将从我的资料库中删除，无法撤销。项目和会话中已保存的副本不受影响。"}</p>
        </ConfirmDialog>
      )}
    </div>
  );
}
