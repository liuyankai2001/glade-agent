import { Activity, ChevronRight, ClipboardList, Folder } from "lucide-react";
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { ConfirmDialog, Dialog } from "../components/Dialog";
import { Shell, WorkspacePage, type Account } from "../components/Shell";
import { LibraryPage } from "../library/LibraryPage";
import { systemResources } from "../library/systemResources";
import { libraryUrl, WorkspaceRoutes } from "../router";
import { TaskPage } from "../tasks/TaskPage";
import { localId, snapshot, type Draft, type FileSelection, type ProjectSummary, type ResourceLibraries } from "../types/workspace";
import { ChatPanel, Welcome } from "./ChatPanel";
import { NewProjectDialog, panels, ProjectDrawer, type Panel } from "./ProjectFiles";
import { deleteProject, getProject, listProjects } from "./projects";
import { RenameProjectDialog, Sidebar, SearchDialog, type Navigate } from "./Sidebar";
import { activeProject, draftKey, initialState, listedProjects, workspaceReducer } from "./workspaceState";
import "./workspace.css";

const emptyDraft: Draft = { text: "", attachments: [] };
const panelIcons = { manifest: ClipboardList, files: Folder, tasks: Activity };
type WorkspaceDialog =
  | { type: "create"; gem?: FileSelection }
  | { type: "rename" | "delete"; project: ProjectSummary }
  | { type: "search" | "deleted" | Panel };

export function Workspace(account: Account) {
  const [state, dispatch] = useReducer(workspaceReducer, initialState);
  const projects = listedProjects(state);
  const listRequest = useRef<AbortController | null>(null);
  const [list, setList] = useState({ loading: true, error: "", cursor: null as string | null });
  const { apiFetch } = account;

  const loadProjects = useCallback(async (cursor: string | null) => {
    // 创建成功后刷新第一页，忽略之前还没返回的分页请求。
    listRequest.current?.abort();
    const controller = new AbortController();
    listRequest.current = controller;
    setList({ loading: true, error: "", cursor });
    try {
      const page = await listProjects(apiFetch, cursor, controller.signal);
      if (controller.signal.aborted) return;
      dispatch({ type: "project-page", items: page.items, append: cursor !== null });
      setList({ loading: false, error: "", cursor: page.nextCursor });
    } catch (error) {
      if (controller.signal.aborted) return;
      setList({ loading: false, error: error instanceof Error ? error.message : "加载项目失败", cursor });
    }
  }, [apiFetch]);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadProjects(null), 0);
    return () => {
      window.clearTimeout(timer);
      listRequest.current?.abort();
    };
  }, [loadProjects]);

  const libraries: ResourceLibraries = { personal: state.resources, system: systemResources };
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const goTo = useNavigate();
  const { pathname, search } = useLocation();
  const section = pathname.startsWith("/library") ? "library" : pathname.startsWith("/tasks") ? "tasks" : "home";
  const lastLibrary = useRef(libraryUrl());
  useEffect(() => {
    if (section === "library") lastLibrary.current = pathname + search;
  }, [section, pathname, search]);

  const [dialog, setDialog] = useState<WorkspaceDialog | null>(null);
  const project = activeProject(state);
  const detailId = project && !project.detailLoaded ? project.id : null;
  const [failure, setFailure] = useState<{ id: string; message: string }>();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!detailId) return;
    const controller = new AbortController();
    const { signal } = controller;
    setFailure(undefined);
    getProject(apiFetch, detailId, signal).then(
      (detail) => {
        if (!signal.aborted) dispatch({ type: "project-detail", detail });
      },
      (cause) => {
        if (!signal.aborted) {
          setFailure({ id: detailId, message: cause instanceof Error ? cause.message : "加载项目详情失败。" });
        }
      },
    );
    return () => controller.abort();
  }, [apiFetch, detailId, attempt]);

  const detailError = failure?.id === detailId ? failure.message : "";
  const fileStatus = detailError ? (
    <div className="ws-detail-error" role="alert">
      <span>{detailError}</span>
      <button className="ws-outline" onClick={() => setAttempt((n) => n + 1)}>重试</button>
    </div>
  ) : detailId ? <p className="ws-hint" role="status">正在加载项目资料…</p> : null;

  const chat = project?.conversations.find((item) => item.id === project.activeConversation);
  const close = () => setDialog(null);
  const create = () => setDialog({ type: "create" });
  const openLibrary = () => { if (section !== "library") void goTo(lastLibrary.current); };
  const goHome = () => { if (section !== "home") void goTo("/"); };

  const navigate: Navigate = (projectId, conversationId) => {
    dispatch({ type: "open", projectId, conversationId });
    setExpanded((old) => new Set(old).add(projectId));
    goHome();
    close();
  };

  function toggle(id: string) {
    setExpanded((old) => {
      const next = new Set(old);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function confirmDelete(id: string, signal: AbortSignal) {
    await deleteProject(apiFetch, id, signal);
    if (signal.aborted) return;
    dispatch({ type: "delete-project", id });
    setExpanded((old) => {
      const next = new Set(old);
      next.delete(id);
      return next;
    });
    setDialog({ type: "deleted" });
    // 重查尚未返回的分页，避免旧列表把已删除项目加回来。
    if (list.loading || (projects.length === 1 && list.cursor)) void loadProjects(list.cursor);
  }

  const home = (
    <WorkspacePage footerNote="项目保存在你的账号下，对话和草稿仅保留在本页。"
      breadcrumb={project ? (
        <>
          <strong className="ws-cut" title={project.name}>{project.name}</strong><ChevronRight />
          <span className="ws-cut" title={chat?.title}>{chat?.title ?? "新建会话"}</span>
        </>
      ) : <strong className="ws-mobile-brand">GLADE</strong>}
      actions={project && (
        <div className="ws-quick">
          {(Object.keys(panels) as Panel[]).map((key) => {
            const Icon = panelIcons[key];
            return <button key={key} onClick={() => setDialog({ type: key })}><Icon />{panels[key]}</button>;
          })}
        </div>
      )}
    >
      {detailError && !dialog && fileStatus}
      {project ? (
        <ChatPanel key={project.id} project={project} libraries={libraries} chat={chat} fileStatus={fileStatus}
          draft={state.drafts[draftKey(project)] ?? emptyDraft}
          onDraft={(draft) => dispatch({ type: "draft", draft })}
          onSend={() => {
            dispatch({ type: "send", id: localId() });
            setExpanded((old) => new Set(old).add(project.id));
          }} />
      ) : (
        <Welcome username={account.user.username} onCreate={create} onLibrary={openLibrary} />
      )}
    </WorkspacePage>
  );

  return (
    <div className="glade">
      <Shell account={account} onHome={() => { dispatch({ type: "home" }); goHome(); }}
        navigation={(hide) => (
          <Sidebar section={section} projects={projects} current={state.activeProject} expanded={expanded} onToggle={toggle}
            loading={list.loading} error={list.error} hasMore={!!list.cursor} onLoad={() => void loadProjects(list.cursor)}
            onNavigate={(id, chatId) => { hide(); navigate(id, chatId); }}
            onRename={(target) => { hide(); setDialog({ type: "rename", project: target }); }}
            onDelete={(target) => { hide(); setDialog({ type: "delete", project: target }); }}
            onSearch={() => { hide(); setDialog({ type: "search" }); }}
            onTasks={() => { hide(); if (section !== "tasks") void goTo("/tasks"); }}
            onCreate={() => { hide(); create(); }} onLibrary={() => { hide(); openLibrary(); }} />
        )}>
        <WorkspaceRoutes home={home} tasks={<TaskPage account={account} onLibrary={openLibrary} />} library={(route) => (
          <LibraryPage route={route} account={account}
            onSave={(resource) => dispatch({ type: "save-resource", resource })}
            onDelete={(id) => dispatch({ type: "delete-resource", id })}
            onUseGem={(item) => {
              goHome();
              setDialog({ type: "create", gem: snapshot(item) });
            }} />
        )} />
      </Shell>
      {dialog?.type === "create" ? (
        <NewProjectDialog apiFetch={apiFetch} initialGem={dialog.gem} onClose={close}
          onCreate={(project, files) => {
            dispatch({ type: "create", project, files });
            setExpanded(new Set([project.id]));
            goHome();
            close();
            void loadProjects(null);
          }} />
      ) : dialog?.type === "rename" ? (
        <RenameProjectDialog apiFetch={apiFetch} project={dialog.project} onClose={close}
          onRenamed={(updated) => {
            dispatch({ type: "rename", project: updated });
            close();
            // 仅在旧列表请求尚未结束时重新加载该页，防止旧名称覆盖改名结果。
            if (list.loading) void loadProjects(list.cursor);
          }} />
      ) : dialog?.type === "delete" ? (
        <ConfirmDialog title="删除项目" confirmLabel="确认删除" pendingLabel="删除中…" onClose={close}
          onConfirm={(signal) => confirmDelete(dialog.project.id, signal)}>
          <p className="ws-hint">确定删除「{dialog.project.name}」吗？删除后无法恢复，项目中排队和运行中的任务将被取消。</p>
        </ConfirmDialog>
      ) : dialog?.type === "deleted" ? (
        <Dialog title="删除成功" onClose={close}>
          <footer className="ws-actions">
            <button type="button" className="ws-primary" data-autofocus onClick={close}>确定</button>
          </footer>
        </Dialog>
      ) : dialog?.type === "search" ? (
        <SearchDialog projects={projects} onNavigate={navigate} onClose={close} />
      ) : project && dialog && (
        <ProjectDrawer key={project.id} apiFetch={apiFetch} project={project} panel={dialog.type} fileStatus={fileStatus}
          onClose={close} onChanged={(detail) => {
            dispatch({ type: "change-file", detail });
            if (list.loading) void loadProjects(list.cursor);
          }} />
      )}
    </div>
  );
}
