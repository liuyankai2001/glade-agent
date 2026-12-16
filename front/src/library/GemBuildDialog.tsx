import { ArrowLeft, Box, ChevronRight, Dna, FolderOpen, Info, Layers, Library, X } from "lucide-react";
import { useState } from "react";
import { Dialog } from "../components/Dialog";
import { LibraryChoices, LocalFile } from "../components/Files";
import {
  gemBuildFields, updateBuildFiles,
  type GemBuildField, type GemBuildFiles, type GemBuildSelection, type ResourceLibraries,
} from "../types/workspace";

type Props = {
  libraries: ResourceLibraries;
  projectName?: string;
  onClose: () => void;
};

function fileCaption(item: GemBuildSelection) {
  if (item.source === "local") return "本地 · " + item.file.name;
  const source = item.source === "system" ? "系统" : "个人";
  return source + " · " + item.name + (item.name === item.file.name ? "" : " · " + item.file.name);
}

export function GemBuildDialog({ libraries, projectName, onClose }: Props) {
  const [name, setName] = useState(() => {
    if (projectName) {
      const suggested = projectName + " 模型";
      return suggested.length <= 40 ? suggested : projectName;
    }
    const total = libraries.personal.filter((item) => item.category === "gem").length;
    return "GEM 模型 " + (total + 1);
  });
  const [files, setFiles] = useState<GemBuildFiles>({});
  const [picker, setPicker] = useState<GemBuildField | null>(null);
  const [error, setError] = useState<{ key: GemBuildField["key"]; message: string }>();
  const [unavailable, setUnavailable] = useState(false);
  const count = gemBuildFields.filter(({ key }) => files[key]).length;
  const ready = name.trim().length > 0 && count === gemBuildFields.length;

  function change(field: GemBuildField, selection?: GemBuildSelection) {
    const next = updateBuildFiles(files, field, selection);
    setFiles(next.files);
    setError(next.error ? { key: field.key, message: next.error } : undefined);
    setUnavailable(false);
    setPicker(null);
  }

  if (picker) {
    const selected = files[picker.key];
    const back = () => setPicker(null);
    return (
      <Dialog key="picker" title={"选择" + picker.label} onClose={back}>
        <LibraryChoices libraries={libraries} category={picker.category} extension={picker.extension}
          initialSource={selected?.source === "system" ? "system" : "personal"}
          onChoose={({ name, file }, source) => change(picker, { name, file, source })} />
        <footer className="ws-actions">
          <button className="ws-outline" type="button" onClick={back}><ArrowLeft />返回</button>
        </footer>
      </Dialog>
    );
  }

  return (
    <Dialog key="build" title="构建 GEM 模型" onClose={onClose}>
      <form className="gem-build" onSubmit={(event) => {
        event.preventDefault();
        if (!ready) return;
        setUnavailable(true);
        event.currentTarget.scrollIntoView({ block: "end" });
      }}>
        <label className="ws-field">模型名称
          <input className="ws-input" data-autofocus required maxLength={40} value={name}
            placeholder="输入模型名称" onChange={(event) => { setName(event.target.value); setUnavailable(false); }} />
        </label>
        <div>
          <div className="ws-row ws-spread gem-caption">
            <span>构建资料</span><small aria-live="polite">已选 {count} / {gemBuildFields.length}</small>
          </div>
          <div className="gem-fields">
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
          </div>
        </div>
        <div className="ws-row gem-save"><FolderOpen /><span>保存位置</span>我的资料库<ChevronRight />GEM 模型</div>
        <p role="status" className={`ws-row ws-hint gem-hint${unavailable ? " is-offline" : ""}`}>
          <Info />{unavailable ? "模型构建服务暂未接入，已保留选择。" : "文件仅在本页使用，不会上传。"}
        </p>
        <footer className="ws-actions">
          <button type="button" className="ws-outline" onClick={onClose}>取消</button>
          <button type="submit" className="ws-primary" disabled={!ready}><Layers />开始构建</button>
        </footer>
      </form>
    </Dialog>
  );
}
