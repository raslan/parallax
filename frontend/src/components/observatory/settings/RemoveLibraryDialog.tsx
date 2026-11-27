import type { ObsRoot } from "@/types/observatory";
import { RemoveAsk, type KeptCounts } from "./RemoveAsk";

/** Ask before removing one library: keep its favorites and names, or delete them too. */
export function RemoveLibraryDialog({
  library,
  counts,
  busy,
  onKeep,
  onDelete,
  onCancel,
}: {
  library: ObsRoot;
  counts: KeptCounts;
  busy?: boolean;
  onKeep: () => void;
  onDelete: () => void;
  onCancel: () => void;
}) {
  return (
    <RemoveAsk
      title={`Remove “${library.name}”?`}
      what="Its file list, previews, converted audio and picked covers will be deleted."
      counts={counts}
      busy={busy}
      onKeep={onKeep}
      onDelete={onDelete}
      onCancel={onCancel}
    />
  );
}
