export type User = { id: number; username: string; email: string | null };

export const categories = {
  gem: "GEM 模型",
  medium: "培养基",
  genome: "基因组",
  protein: "蛋白质序列",
  promoter: "启动子",
  terminator: "终止子",
  rbs: "RBS",
  replication: "复制模块库",
  resistance: "抗性模块库",
  gap: "间隔区段",
} as const;

export type Category = keyof typeof categories;
export const mainCategories = ["gem", "medium", "genome", "protein"] as const;
export const partCategories = ["promoter", "terminator", "rbs"] as const;
export const categoryGroups = [
  { id: "parts", label: "Parts 库", items: partCategories },
  { id: "plasmidComponents", label: "质粒组件库", items: ["replication", "resistance", "gap"] },
] as const;
export const projectSlots = ["gem", "medium"] as const;
export type ProjectSlot = (typeof projectSlots)[number];

export function isPart(category: Category) {
  return partCategories.some((part) => part === category);
}

export function acceptsText(category: Category) {
  return category === "protein" || isPart(category) || categoryGroup(category)?.id === "plasmidComponents";
}

export function categoryGroup(category: Category) {
  return categoryGroups.find((group) => group.items.some((key) => key === category));
}

export function categoryPath(category: Category) {
  const group = categoryGroup(category);
  return (group ? group.label + " / " : "") + categories[category];
}

type LocalAttachment = Readonly<{ name: string; file: File }>;
export type Resource = LocalAttachment & Readonly<{
  id: string;
  category: Category;
  updatedAt: number;
  note: string;
  pasted: boolean;
  origin?: "system-copy" | "generated";
}>;
export type LibrarySource = "personal" | "system";
export type ResourceLibraries = Readonly<Record<LibrarySource, readonly Resource[]>>;

// 选用资料库文件时保留资料和文件 ID，无需下载文件正文。
export type ResourceSummary = Readonly<{
  id: number;
  fileId: number;
  source: LibrarySource;
  category: Category;
  name: string;
  note: string | null;
  filename: string;
  sizeBytes: number;
  updatedAt: number;
}>;

export type LibraryItem = Resource | ResourceSummary;
export type FileSelection = LocalAttachment | ResourceSummary;
// 项目引用的是创建时保存的文件，无需再依赖原资料库记录。
export type ProjectFileSummary = Readonly<{
  kind: "project_file";
  fileId: number;
  name: string;
  filename: string;
  sizeBytes: number;
}>;
export type Attachment = FileSelection | ProjectFileSummary;

export function resourceOrigin(item: LibraryItem, source: LibrarySource) {
  if (source === "system") return "系统预置";
  if ("fileId" in item) return "个人资料";
  if (item.origin === "system-copy") return "系统复制";
  if (item.origin === "generated") return "工具生成";
  return item.pasted ? "粘贴录入" : "本地上传";
}

export const gemBuildFields = [
  { key: "model", label: "参考模型", category: "gem", extension: ".json" },
  { key: "reference", label: "参考基因组", category: "genome", extension: ".gbff" },
  { key: "target", label: "目标基因组", category: "genome", extension: ".gbff" },
] as const;

export type GemBuildField = (typeof gemBuildFields)[number];
export type GemBuildSelection = ResourceSummary | (LocalAttachment & { source: "local" });
export type GemBuildFiles = Partial<Record<GemBuildField["key"], GemBuildSelection>>;

export function fileSelectionError(file: File | ResourceSummary, extension: string) {
  const size = "sizeBytes" in file ? file.sizeBytes : file.size;
  const filename = "filename" in file ? file.filename : file.name;
  if (size === 0) return "文件为空，请重新选择。";
  if (!filename.toLowerCase().endsWith(extension)) return "请选择 " + extension + " 文件。";
  return "";
}

export function updateBuildFiles(files: GemBuildFiles, field: GemBuildField, selection?: GemBuildSelection) {
  const error = selection ? fileSelectionError("file" in selection ? selection.file : selection, field.extension) : "";
  if (error) return { files, error };
  const next = { ...files };
  if (selection) next[field.key] = selection;
  else delete next[field.key];
  return { files: next, error: "" };
}

export function libraryItems(libraries: ResourceLibraries, source: LibrarySource, category?: Category, extension?: string) {
  const items = libraries[source];
  if (!category && !extension) return items;
  return items.filter((item) => (!category || item.category === category)
    && (!extension || !fileSelectionError(item.file, extension)));
}

export type ProjectFiles = Record<ProjectSlot, FileSelection>;
export type Draft = { text: string; attachments: Attachment[] };
export type Message = Draft & { id: string };
export type Conversation = { id: string; title: string; messages: Message[] };
export type ProjectSummary = {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
};
export type ProjectDetail = ProjectSummary & {
  files: Record<ProjectSlot, ProjectFileSummary>;
};
export type Project = ProjectSummary & {
  files: Record<ProjectSlot, Attachment> | null;
  detailLoaded: boolean;
  activeConversation: string | null;
  conversations: Conversation[];
};

export function formatSize(size: number) {
  if (size < 1024) return size + " B";
  if (size < 1024 * 1024) return (size / 1024).toFixed(1) + " KB";
  return (size / 1024 / 1024).toFixed(1) + " MB";
}

export function attachmentFilename(item: Attachment) {
  return "file" in item ? item.file.name : item.filename;
}

export function snapshot(item: FileSelection): FileSelection;
export function snapshot(item: Attachment): Attachment;
export function snapshot(item: Attachment): Attachment {
  return "file" in item ? { name: item.name, file: item.file } : { ...item };
}

let nextId = 0;
export function localId() {
  return String(++nextId);
}

export function personalCopy(resource: Resource): Resource {
  // The record is independent; its immutable File can be shared until replacement.
  return { ...resource, id: "copy-" + localId(), origin: "system-copy", updatedAt: Date.now() };
}
