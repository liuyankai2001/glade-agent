export type User = { id: number; username: string; email: string | null };

export const categories = {
  gem: "GEM 模型",
  medium: "培养基",
  genome: "基因组",
  protein: "蛋白质序列",
  promoter: "启动子",
  terminator: "终止子",
  rbs: "RBS",
} as const;

export type Category = keyof typeof categories;
export const mainCategories = ["gem", "medium", "genome", "protein"] as const;
export const partCategories = ["promoter", "terminator", "rbs"] as const;
export const projectSlots = ["gem", "medium"] as const;
export type ProjectSlot = (typeof projectSlots)[number];

export function isPart(category: Category) {
  return partCategories.some((part) => part === category);
}

export function acceptsText(category: Category) {
  return category === "protein" || isPart(category);
}

export function categoryPath(category: Category) {
  return (isPart(category) ? "Parts 库 / " : "") + categories[category];
}

export type Attachment = Readonly<{ name: string; file: File }>;
export type Resource = Attachment & Readonly<{
  id: string;
  category: Category;
  updatedAt: number;
  note: string;
  pasted: boolean;
}>;
export type LibrarySource = "personal" | "system";
export type ResourceLibraries = Readonly<Record<LibrarySource, readonly Resource[]>>;

export function libraryItems(libraries: ResourceLibraries, source: LibrarySource, category?: Category) {
  const items = libraries[source];
  return category === undefined ? items : items.filter((item) => item.category === category);
}

export type ProjectFiles = Record<ProjectSlot, Attachment>;
export type Draft = { text: string; attachments: Attachment[] };
export type Message = Draft & { id: string };
export type Conversation = { id: string; title: string; messages: Message[] };
export type Project = {
  id: string;
  name: string;
  files: ProjectFiles;
  activeConversation: string | null;
  conversations: Conversation[];
};

export function formatSize(size: number) {
  if (size < 1024) return size + " B";
  if (size < 1024 * 1024) return (size / 1024).toFixed(1) + " KB";
  return (size / 1024 / 1024).toFixed(1) + " MB";
}

// Files are immutable. Retain their bytes without retaining a mutable library record.
export function snapshot({ name, file }: Attachment): Attachment {
  return { name, file };
}

let nextId = 0;
export function localId() {
  return String(++nextId);
}

export function personalCopy(resource: Resource): Resource {
  // The record is independent; its immutable File can be shared until replacement.
  return { ...resource, id: "copy-" + localId(), updatedAt: Date.now() };
}
