import { Activity, ChevronRight, ClipboardList, Folder } from "lucide-react";
import { useReducer, useState } from "react";
import { useNavigate } from "react-router";
import { Shell, type Account } from "../components/Shell";
import { LibraryPage } from "../library/LibraryPage";
import { systemResources } from "../library/systemResources";
import { libraryUrl, WorkspaceRoutes } from "../router";
import { TaskPage } from "../tasks/TaskPage";
import { localId, snapshot, type Attachment, type Draft, type ResourceLibraries } from "../types/workspace";
import { ChatPanel, Welcome } from "./ChatPanel";
import { NewProjectDialog, panels, ProjectDrawer, type Panel } from "./ProjectFiles";
import { Sidebar, SearchDialog, type Navigate } from "./Sidebar";
import { activeProject, draftKey, initialState, workspaceReducer } from "./workspaceState";
import "./workspace.css";

const emptyDraft: Draft = { text: "", attachments: [] };
const panelIcons = { manifest: ClipboardList, files: Folder, tasks: Activity };
type WorkspaceDialog = { type: "create"; gem?: Attachment } | { type: "search" | Panel };

export function Workspace(account: Account) {
  const [state, dispatch] = useReducer(workspaceReducer, initialState);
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

  let number = state.projects.length + 1;
  while (state.projects.some((item) => item.name === "项目 " + number)) number++;

  const home = (
    <div className="glade">
      <Shell account={account}
        navigation={(hide) => (
          <Sidebar projects={state.projects} current={state.activeProject} expanded={expanded} onToggle={toggle}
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
        <NewProjectDialog apiFetch={account.apiFetch} defaultName={"项目 " + number} initialGem={dialog.gem} libraries={libraries} onClose={close}
          onCreate={(name, files) => {
            const id = localId();
            dispatch({ type: "create", id, name, files });
            setExpanded(new Set([id]));
            close();
          }} />
      ) : dialog?.type === "search" ? (
        <SearchDialog projects={state.projects} onNavigate={navigate} onClose={close} />
      ) : project && dialog && (
        <ProjectDrawer apiFetch={account.apiFetch} project={project} panel={dialog.type} libraries={libraries} onClose={close}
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
