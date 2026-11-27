import { RemoveAsk, type KeptCounts } from "./RemoveAsk";

/** Ask before removing every library, the same two ways as removing one. */
export function RemoveAllLibrariesDialog({
  count,
  counts,
  busy,
  onKeep,
  onDelete,
  onCancel,
}: {
  count: number;
  counts: KeptCounts;
  busy?: boolean;
  onKeep: () => void;
  onDelete: () => void;
  onCancel: () => void;
}) {
  return (
    <RemoveAsk
      title={`Remove all ${count} libraries?`}
      what="Their file lists, previews, converted audio and picked covers will be deleted."
      counts={counts}
      busy={busy}
      onKeep={onKeep}
      onDelete={onDelete}
      onCancel={onCancel}
    />
  );
}
