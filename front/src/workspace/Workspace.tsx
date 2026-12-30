import { Activity, ChevronRight, ClipboardList, Folder } from "lucide-react";
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { Shell, type Account } from "../components/Shell";
import { LibraryPage } from "../library/LibraryPage";
import { systemResources } from "../library/systemResources";
import { libraryUrl, WorkspaceRoutes } from "../router";
import { TaskPage } from "../tasks/TaskPage";
import { localId, snapshot, type Attachment, type Draft, type ResourceLibraries } from "../types/workspace";
import { ChatPanel, Welcome } from "./ChatPanel";
import { NewProjectDialog, panels, ProjectDrawer, type Panel } from "./ProjectFiles";
import { listProjects } from "./projects";
import { Sidebar, SearchDialog, type Navigate } from "./Sidebar";
import { activeProject, draftKey, initialState, listedProjects, workspaceReducer } from "./workspaceState";
import "./workspace.css";

const emptyDraft: Draft = { text: "", attachments: [] };
const panelIcons = { manifest: ClipboardList, files: Folder, tasks: Activity };
type WorkspaceDialog = { type: "create"; gem?: Attachment } | { type: "search" | Panel };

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
  const [dialog, setDialog] = useState<WorkspaceDialog | null>(null);
  const project = activeProject(state);
  const chat = project?.conversations.find((item) => item.id === project.activeConversation);
  const close = () => setDialog(null);
  const create = () => setDialog({ type: "create" });
  const openLibrary = () => { void goTo(libraryUrl()); };
  const goHome = () => { void goTo("/"); };

  const navigate: Navigate = (projectId, conversationId) => {
    dispatch({ type: "open", projectId, conversationId });
    setExpanded((old) => new Set(old).add(projectId));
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

  const home = (
    <div className="glade">
      <Shell account={account}
        navigation={(hide) => (
          <Sidebar projects={projects} current={state.activeProject} expanded={expanded} onToggle={toggle}
            loading={list.loading} error={list.error} hasMore={!!list.cursor} onLoad={() => void loadProjects(list.cursor)}
            onNavigate={(id, chatId) => { hide(); navigate(id, chatId); }}
            onSearch={() => { hide(); setDialog({ type: "search" }); }}
            onTasks={() => { hide(); void goTo("/tasks"); }}
            onCreate={() => { hide(); create(); }} onLibrary={() => { hide(); openLibrary(); }} />
        )}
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
        {project ? (
          <ChatPanel project={project} libraries={libraries} chat={chat}
            draft={state.drafts[draftKey(project)] ?? emptyDraft}
            onDraft={(draft) => dispatch({ type: "draft", draft })}
            onSend={() => {
              dispatch({ type: "send", id: localId() });
              setExpanded((old) => new Set(old).add(project.id));
            }} />
        ) : (
          <Welcome username={account.user.username} onCreate={create} onLibrary={openLibrary} />
        )}
      </Shell>
      {dialog?.type === "create" ? (
        <NewProjectDialog apiFetch={apiFetch} initialGem={dialog.gem} onClose={close}
          onCreate={(project, files) => {
            dispatch({ type: "create", project, files });
            setExpanded(new Set([project.id]));
            close();
            void loadProjects(null);
          }} />
      ) : dialog?.type === "search" ? (
        <SearchDialog projects={projects} onNavigate={navigate} onClose={close} />
      ) : project && dialog && (
        <ProjectDrawer apiFetch={account.apiFetch} project={project} panel={dialog.type} onClose={close}
          onChange={(slot, attachment) => dispatch({ type: "change-file", slot, attachment })} />
      )}
    </div>
  );

  return (
    <WorkspaceRoutes home={home} tasks={<TaskPage account={account} />} library={(route) => (
      <LibraryPage route={route} account={account}
        onSave={(resource) => dispatch({ type: "save-resource", resource })}
        onDelete={(id) => dispatch({ type: "delete-resource", id })}
        onUseGem={(item) => {
          goHome();
          setDialog({ type: "create", gem: snapshot(item) });
        }}
        onBack={goHome} />
    )} />
  );
}
