import { ArrowLeft } from "lucide-react";
import type { AuthClient } from "../authClient";
import { Dialog } from "../components/Dialog";
import { ResourceChoices } from "../components/Files";
import type { GemBuildField, LibrarySource, ResourceSummary } from "../types/workspace";

type Props = {
  apiFetch: AuthClient["apiFetch"];
  field: GemBuildField;
  initialSource: LibrarySource;
  onChoose: (item: ResourceSummary) => void;
  onBack: () => void;
};

export function GemResourcePicker({ apiFetch, field, initialSource, onChoose, onBack }: Props) {
  return (
    <Dialog title={"选择" + field.label} onClose={onBack}>
      <ResourceChoices apiFetch={apiFetch} category={field.category} extension={field.extension}
        initialSource={initialSource} onChoose={onChoose} />
      <footer className="ws-actions">
        <button className="ws-outline" type="button" onClick={onBack}><ArrowLeft />返回</button>
      </footer>
    </Dialog>
  );
}
