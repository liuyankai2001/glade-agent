import type { Draft, Project, ProjectDetail, ProjectFiles, ProjectSummary, Resource } from "../types/workspace";

export type WorkspaceState = {
  activeProject: string | null;
  projectIds: string[];
  projectsById: Map<string, Project>;
  resources: Resource[];
  drafts: Record<string, Draft>;
};

export const initialState: WorkspaceState = {
  activeProject: null,
  projectIds: [],
  projectsById: new Map(),
  resources: [],
  drafts: {},
};

export type Action =
  | { type: "home" }
  | { type: "project-page"; items: ProjectSummary[]; append: boolean }
  | { type: "project-detail" | "change-file"; detail: ProjectDetail }
  | { type: "create"; project: ProjectSummary; files: ProjectFiles }
  | { type: "rename"; project: ProjectSummary }
  | { type: "delete-project"; id: string }
  | { type: "open"; projectId: string; conversationId?: string | null }
  | { type: "draft"; draft: Draft }
  | { type: "send"; id: string }
  | { type: "save-resource"; resource: Resource }
  | { type: "delete-resource"; id: string };

export function activeProject(state: WorkspaceState) {
  return state.activeProject ? state.projectsById.get(state.activeProject) : undefined;
}

export function listedProjects(state: WorkspaceState) {
  return state.projectIds.map((id) => state.projectsById.get(id)!);
}

// Each project also has an unsent, unnamed conversation with its own draft.
export function draftKey(project: Project) {
  return project.id + "/" + (project.activeConversation ?? "new");
}

function updateProject(state: WorkspaceState, project: Project): WorkspaceState {
  return {
    ...state,
    activeProject: project.id,
    projectsById: new Map(state.projectsById).set(project.id, project),
  };
}

export function workspaceReducer(state: WorkspaceState, action: Action): WorkspaceState {
  switch (action.type) {
    case "home":
      return { ...state, activeProject: null };
    case "project-page": {
      // 刷新第一页时只重置列表顺序，已打开项目的会话和文件仍留在本页。
      const ids = new Set(action.append ? state.projectIds : []);
      const projectsById = new Map(state.projectsById);
      for (const item of action.items) {
        ids.add(item.id);
        const previous = projectsById.get(item.id);
        projectsById.set(item.id, previous ? { ...previous, ...item } : {
          ...item, files: null, detailLoaded: false, activeConversation: null, conversations: [],
        });
      }
      return { ...state, projectIds: [...ids], projectsById };
    }
    case "project-detail":
    case "change-file": {
      const project = activeProject(state);
      if (project?.id !== action.detail.id) return state;
      const timeChange = Date.parse(action.detail.updatedAt) - Date.parse(project.updatedAt);
      // 迟到的详情只能补齐尚未加载的文件，不能覆盖已经保存的资料。
      if (timeChange < 0 && project.detailLoaded) return state;
      const data = timeChange < 0 ? { files: action.detail.files } : action.detail;
      const next = updateProject(state, { ...project, ...data, detailLoaded: true });
      if (action.type === "change-file" && timeChange > 0) {
        next.projectIds = [project.id, ...state.projectIds.filter((id) => id !== project.id)];
      }
      return next;
    }
    case "create": {
      // 创建接口只返回摘要，本地选择还没有服务端分配的文件 ID。
      const project: Project = {
        ...action.project, files: action.files, detailLoaded: false, activeConversation: null, conversations: [],
      };
      return { ...updateProject(state, project), projectIds: [...new Set([project.id, ...state.projectIds])] };
    }
    case "rename": {
      const { id } = action.project;
      const previous = state.projectsById.get(id);
      if (!previous) return state;
      return {
        ...state,
        projectsById: new Map(state.projectsById).set(id, { ...previous, ...action.project }),
        projectIds: previous.name === action.project.name
          ? state.projectIds : [id, ...state.projectIds.filter((item) => item !== id)],
      };
    }
    case "delete-project": {
      const projectsById = new Map(state.projectsById);
      projectsById.delete(action.id);
      const drafts = { ...state.drafts };
      for (const key of Object.keys(drafts)) {
        if (key.startsWith(action.id + "/")) delete drafts[key];
      }
      return {
        ...state,
        activeProject: state.activeProject === action.id ? null : state.activeProject,
        projectIds: state.projectIds.filter((id) => id !== action.id),
        projectsById,
        drafts,
      };
    }
    case "open": {
      const project = state.projectsById.get(action.projectId);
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
