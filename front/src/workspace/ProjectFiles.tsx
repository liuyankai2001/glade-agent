import { Activity, ArrowUpRight, Box, Check, ClipboardList, FlaskConical, Info, Library, Pencil, Replace } from "lucide-react";
import { useState } from "react";
import { Dialog } from "../components/Dialog";
import { LibraryChoices, LocalFile } from "../components/Files";
import { GemBuildDialog } from "../library/GemBuildDialog";
import {
  categories, projectSlots, snapshot,
  type Attachment, type Project, type ProjectFiles, type ProjectSlot, type ResourceLibraries,
} from "../types/workspace";

type FileFieldsProps = {
  files: Partial<ProjectFiles>;
  libraries: ResourceLibraries;
  onChange: (slot: ProjectSlot, item: Attachment) => void;
  onBuild: () => void;
};

function FileFields({ files, libraries, onChange, onBuild }: FileFieldsProps) {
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
            <div className="ws-row ws-file-actions">
              <button className="ws-outline" aria-label={(selected ? "更换" : "从资料库选择") + label}
                type="button" onClick={() => setPicker(slot)}>
                {selected ? <><Replace />更换</> : <><Library />从资料库选择</>}
              </button>
              {!selected && <LocalFile onPick={(file) => setFile(slot, { name: file.name, file })} />}
            </div>
            {slot === "gem" && (
              <div className="ws-row ws-build-link">
                {selected ? "需要其他模型？" : "没有现成的模型？"}
                <button type="button" onClick={onBuild}>
                  {selected ? "构建新模型" : "构建模型"}<ArrowUpRight />
                </button>
              </div>
            )}
          </div>
        );
      })}
      {picker && (
        <Dialog title={(files[picker] ? "更换 " : "选择 ") + categories[picker]} onClose={() => setPicker(null)}>
          <LibraryChoices libraries={libraries} category={picker} onChoose={(item) => setFile(picker, item)} />
          <footer className="ws-actions">
            <LocalFile onPick={(file) => setFile(picker, { name: file.name, file })} />
            <button type="button" className="ws-outline" onClick={() => setPicker(null)}>返回</button>
          </footer>
        </Dialog>
      )}
    </>
  );
}

export function NewProjectDialog({ defaultName, libraries, initialGem, onCreate, onClose }: {
  defaultName: string;
  libraries: ResourceLibraries;
  initialGem?: Attachment;
  onCreate: (name: string, files: ProjectFiles) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(defaultName);
  const [editing, setEditing] = useState(false);
  const [files, setFiles] = useState<Partial<ProjectFiles>>({ gem: initialGem });
  const [building, setBuilding] = useState(false);
  const { gem, medium } = files;

  if (building) {
    return <GemBuildDialog libraries={libraries} projectName={name.trim() || defaultName} onClose={() => setBuilding(false)} />;
  }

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
      <FileFields files={files} libraries={libraries} onBuild={() => setBuilding(true)}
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

export function ProjectDrawer({ project, panel, libraries, onChange, onClose }: {
  project: Project;
  panel: Panel;
  libraries: ResourceLibraries;
  onChange: FileFieldsProps["onChange"];
  onClose: () => void;
}) {
  const [building, setBuilding] = useState(false);
  if (building) {
    return <GemBuildDialog libraries={libraries} projectName={project.name} onClose={() => setBuilding(false)} />;
  }

  return (
    <Dialog variant="drawer" title={panels[panel]} onClose={onClose}>
      <p className="ws-project-name">{project.name}</p>
      {panel === "files" ? (
        <>
          <h3>项目文件</h3>
          <p className="ws-hint">项目内会话共享，更换只影响当前项目。</p>
          <FileFields files={project.files} libraries={libraries} onChange={onChange} onBuild={() => setBuilding(true)} />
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
