import { Activity, ArrowUpRight, Box, Check, ClipboardList, FlaskConical, Info, Library, Pencil, Replace } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";
import type { AuthClient } from "../authClient";
import { ConfirmDialog, Dialog } from "../components/Dialog";
import { LocalFile, ResourceChoices } from "../components/Files";
import { GemBuildDialog } from "../library/GemBuildDialog";
import { TaskDrawer } from "../tasks/TaskPage";
import {
  attachmentFilename, categories, formatSize, projectSlots, snapshot,
  type Attachment, type FileSelection, type Project, type ProjectDetail, type ProjectFiles, type ProjectSlot, type ProjectSummary,
} from "../types/workspace";
import { changeProjectFile, createProject } from "./projects";

const defaultName = "默认项目名称";

type FileFieldsProps = {
  files: Partial<Record<ProjectSlot, Attachment>>;
  apiFetch: AuthClient["apiFetch"];
  onChange: (slot: ProjectSlot, item: FileSelection) => void;
  onBuild: () => void;
};

function FileFields({ files, apiFetch, onChange, onBuild }: FileFieldsProps) {
  const [picker, setPicker] = useState<ProjectSlot | null>(null);
  const current = picker && files[picker];

  function setFile(slot: ProjectSlot, item: FileSelection) {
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
                {selected && <small title={attachmentFilename(selected)}>{selected.name}</small>}
                {selected && "kind" in selected && (
                  <small title={selected.filename}>
                    {selected.filename !== selected.name && selected.filename + " · "}{formatSize(selected.sizeBytes)}
                  </small>
                )}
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
        <Dialog title={(current ? "更换 " : "选择 ") + categories[picker]} onClose={() => setPicker(null)}>
          <ResourceChoices apiFetch={apiFetch} category={picker}
            initialSource={current && "source" in current ? current.source : "personal"}
            onChoose={(item) => setFile(picker, item)} />
          <footer className="ws-actions">
            <LocalFile onPick={(file) => setFile(picker, { name: file.name, file })} />
            <button type="button" className="ws-outline" onClick={() => setPicker(null)}>返回</button>
          </footer>
        </Dialog>
      )}
    </>
  );
}

function SubmittedTask({ id, apiFetch }: { id: string; apiFetch: AuthClient["apiFetch"] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <p className="ws-hint" role="status">
        <span>构建任务 {id} 已提交。</span>
        <button type="button" className="task-link" onClick={() => setOpen(true)}>查看任务</button>
      </p>
      {open && <TaskDrawer id={id} apiFetch={apiFetch} onClose={() => setOpen(false)} />}
    </>
  );
}

export function NewProjectDialog({ apiFetch, initialGem, onCreate, onClose }: {
  apiFetch: AuthClient["apiFetch"];
  initialGem?: FileSelection;
  onCreate: (project: ProjectSummary, files: ProjectFiles) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState("");
  const [editing, setEditing] = useState(false);
  const [files, setFiles] = useState<Partial<ProjectFiles>>({ gem: initialGem });
  const [building, setBuilding] = useState(false);
  const [taskId, setTaskId] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef<AbortController | null>(null);
  const { gem, medium } = files;

  useEffect(() => () => pending.current?.abort(), []);

  async function submit() {
    if (!gem || !medium || pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setSubmitting(true);
    setError("");
    const selected = { gem, medium };
    try {
      const project = await createProject(apiFetch, name, selected, controller.signal);
      if (!controller.signal.aborted) onCreate(project, selected);
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "创建项目失败，请重试。");
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setSubmitting(false);
    }
  }

  if (building) {
    return <GemBuildDialog apiFetch={apiFetch} projectName={name.trim() || defaultName}
      onSubmitted={setTaskId} onClose={() => setBuilding(false)} />;
  }

  return (
    <Dialog title="新建项目" onClose={onClose} busy={submitting}>
      <fieldset className="ws-project-fields" disabled={submitting}>
        <div className="ws-row ws-name">
          <span>项目名称</span>
          {editing ? (
            <>
              <input className="ws-input" autoFocus aria-label="项目名称" maxLength={40} value={name}
                placeholder={defaultName} onChange={(event) => { setName(event.target.value); setError(""); }}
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
        <FileFields files={files} apiFetch={apiFetch} onBuild={() => setBuilding(true)}
          onChange={(slot, item) => { setFiles((old) => ({ ...old, [slot]: item })); setError(""); }} />
      </fieldset>
      {taskId ? <SubmittedTask id={taskId} apiFetch={apiFetch} /> :
        <p className="ws-hint ws-row"><Info />本地上传的文件仅保存到项目，不会加入个人资料库。</p>}
      {error && <p className="ws-error" role="alert">{error}</p>}
      <footer className="ws-actions">
        <button className="ws-outline" disabled={submitting} onClick={onClose}>取消</button>
        <button className="ws-primary" disabled={!gem || !medium || submitting} onClick={submit}>
          {submitting ? "创建中…" : "创建项目"}
        </button>
      </footer>
    </Dialog>
  );
}

export const panels = { manifest: "设计清单", files: "项目资料", tasks: "任务记录" };
export type Panel = keyof typeof panels;

function FileComparisonRow({ label, item }: { label: string; item: Attachment }) {
  const filename = attachmentFilename(item);
  const size = "file" in item ? item.file.size : item.sizeBytes;
  return (
    <div>
      <dt>{label}</dt>
      <dd>
        {item.name}
        <small>{filename !== item.name && filename + " · "}{formatSize(size)}</small>
      </dd>
    </div>
  );
}

export function ProjectDrawer({ apiFetch, project, panel, fileStatus, onChanged, onClose }: {
  apiFetch: AuthClient["apiFetch"];
  project: Project;
  panel: Panel;
  fileStatus: ReactNode;
  onChanged: (detail: ProjectDetail) => void;
  onClose: () => void;
}) {
  const [building, setBuilding] = useState(false);
  const [taskId, setTaskId] = useState("");
  const [selection, setSelection] = useState<{ slot: ProjectSlot; item: FileSelection }>();
  const [notice, setNotice] = useState("");

  if (building) {
    return <GemBuildDialog apiFetch={apiFetch} projectName={project.name}
      onSubmitted={setTaskId} onClose={() => setBuilding(false)} />;
  }

  return (
    <Dialog variant="drawer" title={panels[panel]} onClose={onClose}>
      <p className="ws-project-name">{project.name}</p>
      {panel === "files" ? (
        <>
          <h3>项目文件</h3>
          {fileStatus ?? (project.files && (
            <>
              <p className="ws-hint" role="status">{notice || "项目内所有会话共用这两份资料。"}</p>
              <FileFields files={project.files} apiFetch={apiFetch} onBuild={() => setBuilding(true)}
                onChange={(slot, item) => { setNotice(""); setSelection({ slot, item }); }} />
              {selection && (
                <ConfirmDialog title={`更换${categories[selection.slot]}？`} confirmLabel="确认更换" pendingLabel="更换中…"
                  onClose={() => setSelection(undefined)}
                  onConfirm={async (signal) => {
                    const { slot, item } = selection;
                    const detail = await changeProjectFile(apiFetch, project.id, slot, item, signal);
                    if (signal.aborted) return;
                    onChanged(detail);
                    setSelection(undefined);
                    setNotice(`${categories[slot]}已保存，项目内所有会话共用这两份资料。`);
                  }}>
                  <p className="ws-hint">更换后，「{project.name}」内的所有会话将使用新资料。已提交的任务和已发送的消息不受影响。</p>
                  <dl className="ws-file-comparison">
                    <FileComparisonRow label="当前" item={project.files[selection.slot]} />
                    <FileComparisonRow label="更换为" item={selection.item} />
                  </dl>
                </ConfirmDialog>
              )}
            </>
          ))}
          {taskId && <SubmittedTask id={taskId} apiFetch={apiFetch} />}
        </>
      ) : (
        <div className="ws-empty">
          {panel === "manifest" ? <ClipboardList /> : <Activity />}
          <strong>{panel === "manifest" ? "暂无设计清单内容" : "暂无任务记录"}</strong>
          <p>{panel === "manifest" ? "设计清单服务暂未接入。" : "本页项目暂未关联服务端任务。"}</p>
          {panel === "tasks" && <Link className="task-link" onClick={onClose} to="/tasks">查看我的全部任务</Link>}
        </div>
      )}
    </Dialog>
  );
}
