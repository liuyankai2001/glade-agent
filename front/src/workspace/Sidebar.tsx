import {
  ChevronDown, ChevronRight, Ellipsis, Folder, FolderOpen, Library, ListChecks, MessageSquare, Pencil, Plus, Search, SquarePen, Trash2,
} from "lucide-react";
import { useEffect, useRef, useState, type SubmitEvent } from "react";
import type { AuthClient } from "../authClient";
import { Dialog } from "../components/Dialog";
import { Menu } from "../components/Menu";
import type { Project, ProjectSummary } from "../types/workspace";
import { renameProject } from "./projects";

export type Navigate = (projectId: string, conversationId?: string | null) => void;

export function Sidebar({
  section, projects, current, expanded, loading, error, hasMore, onLoad, onToggle, onNavigate,
  onCreate, onRename, onDelete, onSearch, onLibrary, onTasks,
}: {
  section: "home" | "library" | "tasks";
  projects: Project[];
  current: string | null;
  expanded: Set<string>;
  loading: boolean;
  error: string;
  hasMore: boolean;
  onLoad: () => void;
  onToggle: (id: string) => void;
  onNavigate: Navigate;
  onCreate: () => void;
  onRename: (project: ProjectSummary) => void;
  onDelete: (project: ProjectSummary) => void;
  onSearch: () => void;
  onLibrary: () => void;
  onTasks: () => void;
}) {
  return (
    <>
      <button className="ws-nav-link" onClick={onCreate}><Plus />新建项目</button>
      <button className="ws-nav-link" onClick={onSearch}><Search />搜索</button>
      <button className="ws-nav-link" aria-current={section === "library" ? "page" : undefined} onClick={onLibrary}>
        <Library />资料库
      </button>
      <button className="ws-nav-link" aria-current={section === "tasks" ? "page" : undefined} onClick={onTasks}>
        <ListChecks />我的任务
      </button>
      <h2 className="ws-nav-title">我的项目</h2>
      <div className="ws-project-list">
        {!projects.length && !loading && !error && <p className="ws-nav-empty">暂无项目</p>}
        {projects.map((project) => {
          const { id, name, conversations, activeConversation } = project;
          const open = expanded.has(id);
          const active = section === "home" && id === current;
          return (
            <div key={id} className="ws-tree">
              <div className="ws-row">
                <button className="ws-fold" onClick={() => onToggle(id)}
                  aria-expanded={open} aria-label={(open ? "收起" : "展开") + name}>
                  {open ? <ChevronDown /> : <ChevronRight />}
                </button>
                <button className={`ws-folder${active ? " current" : ""}`} aria-expanded={open}
                  onClick={() => active ? onToggle(id) : onNavigate(id)}>
                  {open ? <FolderOpen /> : <Folder />}<span className="ws-cut" title={name}>{name}</span>
                </button>
                <button className="ws-icon" aria-label={`在「${name}」中新建会话`} onClick={() => onNavigate(id, null)}>
                  <Plus />
                </button>
                <Menu label={`项目「${name}」的更多操作`} trigger={<Ellipsis />} align="right">
                  <button type="button" onClick={() => onRename(project)}><Pencil />重命名</button>
                  <button type="button" className="ws-danger" onClick={() => onDelete(project)}><Trash2 />删除</button>
                </Menu>
              </div>
              {open && (
                <div className="ws-branch">
                  <button aria-current={active && !activeConversation ? "page" : undefined}
                    onClick={() => onNavigate(id, null)}><SquarePen />新建会话</button>
                  {conversations.map((chat) => (
                    <button key={chat.id} aria-current={active && activeConversation === chat.id ? "page" : undefined}
                      onClick={() => onNavigate(id, chat.id)}>
                      <MessageSquare /><span className="ws-cut" title={chat.title}>{chat.title}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })}
        {loading ? <p className="ws-nav-empty" role="status">正在加载项目…</p> : error ? (
          <div className="ws-project-error">
            <p role="alert">{error}</p>
            <button type="button" onClick={onLoad}>重试</button>
          </div>
        ) : hasMore && <button type="button" className="ws-more-projects" onClick={onLoad}>加载更多项目</button>}
      </div>
    </>
  );
}

export function RenameProjectDialog({ apiFetch, project, onRenamed, onClose }: {
  apiFetch: AuthClient["apiFetch"];
  project: ProjectSummary;
  onRenamed: (project: ProjectSummary) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(project.name);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const trimmed = name.trim();
  const invalid = !trimmed ? "请输入项目名称。" : Array.from(trimmed).length > 40 ? "项目名称不能超过 40 个字符。" : "";
  const canSave = !invalid && trimmed !== project.name;

  useEffect(() => () => pending.current?.abort(), []);

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSave || pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setSaving(true);
    setError("");
    try {
      const updated = await renameProject(apiFetch, project.id, trimmed, controller.signal);
      if (!controller.signal.aborted) onRenamed(updated);
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "修改项目名称失败，请重试。");
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setSaving(false);
    }
  }

  return (
    <Dialog title="重命名项目" onClose={onClose} busy={saving}>
      <form className="ws-rename" onSubmit={submit}>
        <label className="ws-field">项目名称
          <input className="ws-input" data-autofocus required disabled={saving} value={name}
            aria-invalid={!!invalid} onFocus={(event) => event.target.select()}
            onChange={(event) => { setName(event.target.value); setError(""); }} />
        </label>
        {(invalid || error) && <p role="alert" className="ws-error">{invalid || error}</p>}
        <footer className="ws-actions">
          <button type="button" className="ws-outline" disabled={saving} onClick={onClose}>取消</button>
          <button type="submit" className="ws-primary" disabled={!canSave || saving}>{saving ? "保存中…" : "保存"}</button>
        </footer>
      </form>
    </Dialog>
  );
}

export function SearchDialog({ projects, onNavigate, onClose }: {
  projects: Project[];
  onNavigate: Navigate;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(30);
  const filter = query.trim().toLowerCase();
  const results = projects.flatMap((project) => [
    { title: project.name, project, chatId: undefined },
    ...project.conversations.map((chat) => ({ title: chat.title, project, chatId: chat.id })),
  ]).filter((item) => item.title.toLowerCase().includes(filter));

  return (
    <Dialog title="搜索" onClose={onClose}>
      <label className="ws-search">
        <Search /><input type="search" data-autofocus placeholder="搜索项目或会话" aria-label="搜索项目或会话"
          value={query} onChange={(event) => { setQuery(event.target.value); setLimit(30); }} />
      </label>
      <div className="ws-results">
        {!results.length && <p className="ws-hint">没有匹配的项目或会话</p>}
        {results.slice(0, limit).map(({ title, project, chatId }) => (
          <button className="ws-pick" key={project.id + "/" + chatId} onClick={() => onNavigate(project.id, chatId)}>
            {chatId ? <MessageSquare /> : <Folder />}
            <span className="ws-copy"><strong>{title}</strong><small>{chatId ? project.name : "项目"}</small></span>
            <ChevronRight />
          </button>
        ))}
        {results.length > limit && <button className="ws-outline" onClick={() => setLimit(limit + 30)}>加载更多</button>}
      </div>
    </Dialog>
  );
}
