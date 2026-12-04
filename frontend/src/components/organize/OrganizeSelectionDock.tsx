import { FolderInput, FolderOutput, Loader2, Pencil, Tags, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SelectionBar } from "@/components/SelectionBar";
import { DELETE_CHUNK } from "@/lib/organizeDelete";

// Five long labels: tighter on the phone layout, so they take two lines at 375px, not three.
const ACTION = "max-md:px-2";
const ICON = "mr-2 h-3.5 w-3.5 max-md:mr-0";

/** The action dock shown while files are selected: move, rename and delete. */
export function OrganizeSelectionDock({
  count,
  bytes,
  deleting,
  progress,
  onClear,
  onMoveToFolder,
  onMoveToSubfolder,
  onRename,
  onTags,
  onDelete,
  editedCount = 0,
}: {
  /** How many of the selected files have a staged tag edit. */
  editedCount?: number;
  count: number;
  bytes: number;
  deleting: boolean;
  /** How many paths a running delete has sent so far, of how many in total. */
  progress: { sent: number; total: number } | null;
  onClear: () => void;
  onMoveToFolder: () => void;
  onMoveToSubfolder: () => void;
  onRename: () => void;
  /** Show or hide the embedded-tags panel for the selection. */
  onTags: () => void;
  onDelete: () => void;
}) {
  return (
    <SelectionBar count={count} bytes={bytes} onClear={onClear} crowded>
      <Button
        variant="outline"
        size="sm"
        className={ACTION}
        disabled={deleting}
        onClick={onMoveToFolder}
      >
        <FolderOutput className={ICON} />
        Move to folder
      </Button>
      <Button
        variant="outline"
        size="sm"
        className={ACTION}
        disabled={deleting}
        onClick={onMoveToSubfolder}
      >
        <FolderInput className={ICON} />
        Move to subfolder
      </Button>
      <Button variant="outline" size="sm" className={ACTION} disabled={deleting} onClick={onRename}>
        <Pencil className={ICON} />
        Rename
      </Button>
      <Button variant="outline" size="sm" className={ACTION} onClick={onTags}>
        <Tags className={ICON} />
        Tags
        {editedCount > 0 && (
          <span className="ml-1.5 text-xs font-normal text-amber-400">· {editedCount} edited</span>
        )}
      </Button>
      <Button
        variant="destructive"
        size="sm"
        className={ACTION}
        disabled={deleting}
        onClick={onDelete}
      >
        {deleting ? (
          <>
            <Loader2 className={`${ICON} animate-spin`} />
            {progress && progress.total > DELETE_CHUNK ? (
              // Big selections go in batches of 500: show how far it has got.
              <span className="tabular-nums">
                Deleting{" "}
                <span key={progress.sent} className="inline-block animate-pop">
                  {progress.sent.toLocaleString()}
                </span>{" "}
                / {progress.total.toLocaleString()}…
              </span>
            ) : (
              "Deleting…"
            )}
          </>
        ) : (
          <>
            <Trash2 className={ICON} />
            Delete
          </>
        )}
      </Button>
    </SelectionBar>
  );
}
