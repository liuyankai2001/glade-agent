import type { Attachment, Draft, Project, ProjectFiles, ProjectSlot, Resource } from "../types/workspace";

export type WorkspaceState = {
  activeProject: string | null;
  projects: Project[];
  resources: Resource[];
  drafts: Record<string, Draft>;
};

export const initialState: WorkspaceState = {
  activeProject: null,
  projects: [],
  resources: [],
  drafts: {},
};

export type Action =
  | { type: "create"; id: string; name: string; files: ProjectFiles }
  | { type: "open"; projectId: string; conversationId?: string | null }
  | { type: "change-file"; slot: ProjectSlot; attachment: Attachment }
  | { type: "draft"; draft: Draft }
  | { type: "send"; id: string }
  | { type: "save-resource"; resource: Resource }
  | { type: "delete-resource"; id: string };

export function activeProject(state: WorkspaceState) {
  return state.projects.find((project) => project.id === state.activeProject);
}

// Each project also has an unsent, unnamed conversation with its own draft.
export function draftKey(project: Project) {
  return project.id + "/" + (project.activeConversation ?? "new");
}

function updateProject(state: WorkspaceState, project: Project): WorkspaceState {
  return {
    ...state,
    activeProject: project.id,
    projects: state.projects.map((item) => item.id === project.id ? project : item),
  };
}

export function workspaceReducer(state: WorkspaceState, action: Action): WorkspaceState {
  switch (action.type) {
    case "create": {
      const project: Project = {
        id: action.id, name: action.name, files: action.files, activeConversation: null, conversations: [],
      };
      return { ...state, activeProject: project.id, projects: [project, ...state.projects] };
    }
    case "open": {
      const project = state.projects.find((item) => item.id === action.projectId);
      if (!project) return state;
      const { conversationId } = action;
      if (conversationId === undefined) return { ...state, activeProject: project.id };
      if (conversationId !== null && !project.conversations.some((item) => item.id === conversationId)) {
        return state;
      }
      return updateProject(state, { ...project, activeConversation: conversationId });
    }
    case "save-resource":
      return {
        ...state,
        resources: [action.resource, ...state.resources.filter((item) => item.id !== action.resource.id)],
      };
    case "delete-resource":
      return { ...state, resources: state.resources.filter((item) => item.id !== action.id) };
  }

  const project = activeProject(state);
  if (!project) return state;
  if (action.type === "change-file") {
    return updateProject(state, {
      ...project, files: { ...project.files, [action.slot]: action.attachment },
    });
  }
  const key = draftKey(project);
  if (action.type === "draft") return { ...state, drafts: { ...state.drafts, [key]: action.draft } };
  const draft = state.drafts[key];
  if (!draft || (!draft.text.trim() && !draft.attachments.length)) return state;

  const message = { ...draft, id: action.id, text: draft.text.trim() };
  const current = project.conversations.find((item) => item.id === project.activeConversation);
  const title = message.text.split(/\r?\n/, 1)[0] || message.attachments[0].name;
  const next = current
    ? { ...current, messages: [...current.messages, message] }
    : { id: action.id, title: Array.from(title).slice(0, 36).join(""), messages: [message] };
  const drafts = { ...state.drafts };
  delete drafts[key];
  return updateProject({ ...state, drafts }, {
    ...project,
    activeConversation: next.id,
    conversations: [next, ...project.conversations.filter((item) => item.id !== next.id)],
  });
}
