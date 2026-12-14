import { Activity, Box, Check, ClipboardList, FlaskConical, Info, Library, Pencil, Replace } from "lucide-react";
import { useState } from "react";
import { Dialog } from "../components/Dialog";
import { FileChoices, LocalFile } from "../components/Files";
import {
  categories, projectSlots, snapshot,
  type Attachment, type Project, type ProjectFiles, type ProjectSlot, type Resource,
} from "../types/workspace";

type FileFieldsProps = {
  files: Partial<ProjectFiles>;
  resources: Resource[];
  onChange: (slot: ProjectSlot, item: Attachment) => void;
};

function FileFields({ files, resources, onChange }: FileFieldsProps) {
  const [picker, setPicker] = useState<ProjectSlot | null>(null);

  function setFile(slot: ProjectSlot, item: Attachment) {
    onChange(slot, snapshot(item));
    setPicker(null);
  }

  return (
    <>
      {projectSlots.map((slot) => {
        const selected = files[slot];
        const label = categories[slot];
        return (
          <div key={slot} className={`ws-file-row${selected ? " has-file" : ""}`}>
            <div className="ws-row">
              <span className={`ws-symbol is-${slot}`}>{slot === "gem" ? <Box /> : <FlaskConical />}</span>
              <div className="ws-copy">
                <strong>{label}</strong>
                {selected && <small title={selected.file.name}>{selected.name}</small>}
              </div>
            </div>
            <div className="ws-row">
              <button className="ws-outline" aria-label={(selected ? "更换" : "从资料库选择") + label}
                type="button" onClick={() => setPicker(slot)}>
                {selected ? <><Replace />更换</> : <><Library />从资料库选择</>}
              </button>
              {!selected && <LocalFile onPick={(file) => setFile(slot, { name: file.name, file })} />}
            </div>
          </div>
        );
      })}
      {picker && (
        <Dialog title={(files[picker] ? "更换 " : "选择 ") + categories[picker]} onClose={() => setPicker(null)}>
          <LocalFile onPick={(file) => setFile(picker, { name: file.name, file })} />
          <h3>我的资料库</h3>
          <FileChoices items={resources.filter((item) => item.category === picker)}
            empty="该分类还没有资料，可以从本地选择文件。"
            onChoose={(item) => setFile(picker, item)} />
          <footer className="ws-actions">
            <button type="button" className="ws-outline" onClick={() => setPicker(null)}>返回</button>
          </footer>
        </Dialog>
      )}
    </>
  );
}

export function NewProjectDialog({ defaultName, resources, onCreate, onClose }: {
  defaultName: string;
  resources: Resource[];
  onCreate: (name: string, files: ProjectFiles) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(defaultName);
  const [editing, setEditing] = useState(false);
  const [files, setFiles] = useState<Partial<ProjectFiles>>({});
  const { gem, medium } = files;

  return (
    <Dialog title="新建项目" onClose={onClose}>
      <div className="ws-row ws-name">
        <span>项目名称</span>
        {editing ? (
          <>
            <input className="ws-input" autoFocus aria-label="项目名称" maxLength={40} value={name}
              placeholder={defaultName} onChange={(event) => setName(event.target.value)}
              onKeyDown={(event) => {
                if (!event.nativeEvent.isComposing && event.key === "Enter") setEditing(false);
              }} />
            <button className="ws-icon" onClick={() => setEditing(false)} aria-label="完成改名"><Check /></button>
          </>
        ) : (
          <button className="ws-edit-name" aria-label="修改项目名称" onClick={() => setEditing(true)}>
            <span className="ws-cut">{name.trim() || defaultName}</span><Pencil />
          </button>
        )}
      </div>
      <FileFields files={files} resources={resources}
        onChange={(slot, item) => setFiles((old) => ({ ...old, [slot]: item }))} />
      <p className="ws-hint ws-row"><Info />创建后可在「项目资料」中分别更换。</p>
      <footer className="ws-actions">
        <button className="ws-outline" onClick={onClose}>取消</button>
        <button className="ws-primary" disabled={!gem || !medium}
          onClick={() => { if (gem && medium) onCreate(name.trim() || defaultName, { gem, medium }); }}>
          创建项目
        </button>
      </footer>
    </Dialog>
  );
}

export const panels = { manifest: "设计清单", files: "项目资料", tasks: "任务记录" };
export type Panel = keyof typeof panels;

export function ProjectDrawer({ project, panel, resources, onChange, onClose }: {
  project: Project;
  panel: Panel;
  resources: Resource[];
  onChange: FileFieldsProps["onChange"];
  onClose: () => void;
}) {
  return (
    <Dialog variant="drawer" title={panels[panel]} onClose={onClose}>
      <p className="ws-project-name">{project.name}</p>
      {panel === "files" ? (
        <>
          <h3>项目文件</h3>
          <p className="ws-hint">项目内会话共享，更换只影响当前项目。</p>
          <FileFields files={project.files} resources={resources} onChange={onChange} />
        </>
      ) : (
        <div className="ws-empty">
          {panel === "manifest" ? <ClipboardList /> : <Activity />}
          <strong>{panel === "manifest" ? "暂无设计清单内容" : "暂无任务记录"}</strong>
          <p>{panel === "manifest" ? "设计清单服务暂未接入。" : "任务服务暂未接入，当前不会执行任务。"}</p>
        </div>
      )}
    </Dialog>
  );
}
