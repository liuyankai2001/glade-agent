import { Box, ChevronRight, Dna, FolderOpen, Info, Layers, Library, X } from "lucide-react";
import { useEffect, useRef, useState, type SubmitEvent } from "react";
import type { AuthClient } from "../authClient";
import { Dialog } from "../components/Dialog";
import { LocalFile } from "../components/Files";
import {
  gemBuildFields, updateBuildFiles,
  type GemBuildField, type GemBuildFiles, type GemBuildSelection,
} from "../types/workspace";
import { createGemBuildTask } from "./createGemBuildTask";
import { GemResourcePicker } from "./GemResourcePicker";

type Props = {
  apiFetch: AuthClient["apiFetch"];
  defaultName?: string;
  projectName?: string;
  onSubmitted: (taskId: string) => void;
  onClose: () => void;
};

function fileCaption(item: GemBuildSelection) {
  if (item.source === "local") return "本地 · " + item.file.name;
  const source = item.source === "system" ? "系统" : "个人";
  return source + " · " + item.name + (item.name === item.filename ? "" : " · " + item.filename);
}

export function GemBuildDialog({ apiFetch, defaultName, projectName, onSubmitted, onClose }: Props) {
  const [name, setName] = useState(() => {
    if (projectName) {
      const suggested = projectName + " 模型";
      return suggested.length <= 40 ? suggested : projectName;
    }
    return defaultName ?? "GEM 模型 1";
  });
  const [files, setFiles] = useState<GemBuildFiles>({});
  const [picker, setPicker] = useState<GemBuildField | null>(null);
  const [error, setError] = useState<{ key: GemBuildField["key"]; message: string }>();
  const [submitError, setSubmitError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const requestId = useRef<string | null>(null);
  const count = gemBuildFields.filter(({ key }) => files[key]).length;
  const ready = name.trim().length > 0 && count === gemBuildFields.length;

  useEffect(() => () => pending.current?.abort(), []);

  function resetSubmission() {
    requestId.current = null;
    setSubmitError("");
  }

  function change(field: GemBuildField, selection?: GemBuildSelection) {
    const next = updateBuildFiles(files, field, selection);
    setFiles(next.files);
    setError(next.error ? { key: field.key, message: next.error } : undefined);
    if (!next.error) resetSubmission();
    setPicker(null);
  }

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const { model, reference, target } = files;
    if (pending.current || !name.trim() || !model || !reference || !target) return;

    // 未收到确认时，原表单重试沿用同一个提交标识。
    const controller = new AbortController();
    pending.current = controller;
    requestId.current ??= crypto.randomUUID();
    setSubmitting(true);
    setSubmitError("");
    try {
      const taskId = await createGemBuildTask(apiFetch, {
        modelName: name, files: { model, reference, target },
      }, requestId.current, controller.signal);
      if (controller.signal.aborted) return;
      onSubmitted(taskId);
      onClose();
    } catch (cause) {
      if (!controller.signal.aborted) {
        setSubmitError(cause instanceof Error ? cause.message : "任务提交失败，请稍后重试。");
      }
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setSubmitting(false);
    }
  }

  if (picker) {
    return (
      <GemResourcePicker apiFetch={apiFetch} field={picker}
        initialSource={files[picker.key]?.source === "system" ? "system" : "personal"}
        onChoose={(item) => change(picker, item)} onBack={() => setPicker(null)} />
    );
  }

  return (
    <Dialog title="构建 GEM 模型" onClose={onClose} busy={submitting}>
      <form className="gem-build" onSubmit={handleSubmit}>
        <label className="ws-field">模型名称
          <input className="ws-input" data-autofocus required maxLength={40} value={name} disabled={submitting}
            placeholder="输入模型名称" onChange={(event) => { setName(event.target.value); resetSubmission(); }} />
        </label>
        <div>
          <div className="ws-row ws-spread gem-caption">
            <span>构建资料</span><small aria-live="polite">已选 {count} / {gemBuildFields.length}</small>
          </div>
          <fieldset className="gem-fields" aria-label="构建资料" disabled={submitting}>
            {gemBuildFields.map((field) => {
              const selected = files[field.key];
              const model = field.category === "gem";
              const caption = selected ? fileCaption(selected) : field.extension.slice(1).toUpperCase();
              return (
                <div key={field.key} role="group" aria-label={field.label} className="gem-field">
                  <div className="ws-row gem-identity">
                    <span className={`ws-symbol is-${field.category}`}>{model ? <Box /> : <Dna />}</span>
                    <div className="ws-copy">
                      <strong>{field.label}</strong>
                      <small title={caption}>{caption}</small>
                    </div>
                  </div>
                  <button type="button" className="ws-outline gem-library" onClick={() => setPicker(field)}>
                    <Library />{selected ? "从库更换" : model ? "从 GEM 库选择" : "从基因组库选择"}
                  </button>
                  <LocalFile accept={field.extension} ariaLabel={"本地上传" + field.label}
                    onPick={(file) => change(field, { name: file.name, file, source: "local" })} />
                  {selected && (
                    <button type="button" className="ws-icon" aria-label={"移除" + field.label}
                      onClick={() => change(field)}><X /></button>
                  )}
                  {error?.key === field.key && (
                    <p role="alert" className="ws-error">{error.message}{selected && "已保留原文件。"}</p>
                  )}
                </div>
              );
            })}
          </fieldset>
        </div>
        <div className="ws-row gem-save"><FolderOpen /><span>保存位置</span>我的资料库<ChevronRight />GEM 模型</div>
        <p className="ws-row ws-hint gem-hint">
          <Info />{projectName ? "本次任务将独立提交到你的账号，构建完成后可从资料库选择模型。" : "提交时仅上传本地文件，资料库文件直接引用。"}
        </p>
        {submitError && <p role="alert" className="ws-error">{submitError}</p>}
        <footer className="ws-actions">
          <button type="button" className="ws-outline" onClick={onClose} disabled={submitting}>取消</button>
          <button type="submit" className="ws-primary" disabled={!ready || submitting}>
            <Layers />{submitting ? "正在提交…" : "开始构建"}
          </button>
        </footer>
      </form>
    </Dialog>
  );
}
