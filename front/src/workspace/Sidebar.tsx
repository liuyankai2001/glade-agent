import {
  ChevronDown, ChevronRight, Folder, FolderOpen, Library, ListChecks, MessageSquare, Plus, Search, SquarePen,
} from "lucide-react";
import { useState } from "react";
import { Dialog } from "../components/Dialog";
import type { Project } from "../types/workspace";

export type Navigate = (projectId: string, conversationId?: string | null) => void;

export function Sidebar({
  projects, current, expanded, loading, error, hasMore, onLoad, onToggle, onNavigate, onCreate, onSearch, onLibrary, onTasks,
}: {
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
  onSearch: () => void;
  onLibrary: () => void;
  onTasks: () => void;
}) {
  return (
    <>
      <button className="ws-nav-link" onClick={onCreate}><Plus />新建项目</button>
      <button className="ws-nav-link" onClick={onSearch}><Search />搜索</button>
      <button className="ws-nav-link" onClick={onLibrary}><Library />资料库</button>
      <button className="ws-nav-link" onClick={onTasks}><ListChecks />我的任务</button>
      <h2 className="ws-nav-title">我的项目</h2>
      {!projects.length && !loading && !error && <p className="ws-nav-empty">暂无项目</p>}
      {projects.map((project) => {
        const { id, name, conversations, activeConversation } = project;
        const open = expanded.has(id);
        const active = id === current;
        return (
          <div key={id} className="ws-tree">
            <div className="ws-row">
              <button className="ws-fold" onClick={() => onToggle(id)}
                aria-expanded={open} aria-label={(open ? "收起" : "展开") + name}>
                {open ? <ChevronDown /> : <ChevronRight />}
              </button>
              <button className={`ws-folder${active ? " current" : ""}`} onClick={() => onNavigate(id)}>
                {open ? <FolderOpen /> : <Folder />}<span className="ws-cut" title={name}>{name}</span>
              </button>
              <button className="ws-icon" aria-label={`在「${name}」中新建会话`} onClick={() => onNavigate(id, null)}>
                <Plus />
              </button>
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
    </>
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
