import { useMemo, useState } from "react";
import { FolderOutput, Loader2 } from "lucide-react";
import { FitDialogContent } from "@/components/FitDialogContent";
import { FolderPicker } from "@/components/folder-picker/FolderPicker";
import { Button } from "@/components/ui/button";
import { Dialog, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { getErrorMessage } from "@/lib/api/client";
import { folderMap } from "@/lib/folderTree";
import { REDACTED_FOLDER } from "@/lib/organizeRedact";
import { baseName } from "@/lib/path";

/**
 * "Move to folder" popup: pick any scanned folder, starting where the files are. `onSubmit`
 * throws on failure and the message shows here while the dialog stays open.
 */
export function MoveToFolderDialog({
  open,
  onOpenChange,
  summary,
  currentPath,
  root,
  folders,
  dest,
  onDest,
  loadError,
  onSubmit,
  redact = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  summary: string;
  /** The folder the files are in; it can't be the destination. */
  currentPath: string;
  /** The chosen folder; undefined, like `folders`, while they load. */
  root: string | undefined;
  /** Every scanned folder below `root`. */
  folders: string[] | undefined;
  dest: string;
  onDest: (path: string) => void;
  loadError?: string;
  onSubmit: (destination: string) => Promise<void>;
  redact?: boolean;
}) {
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const map = useMemo(
    () => (root !== undefined && folders ? folderMap(root, folders) : undefined),
    [root, folders],
  );
  const ready = map !== undefined && dest !== currentPath;

  const close = () => {
    setSubmitError("");
    onOpenChange(false);
  };

  const submit = async () => {
    if (!ready) return;
    setSubmitting(true);
    setSubmitError("");
    try {
      await onSubmit(dest);
      close();
    } catch (e) {
      setSubmitError(getErrorMessage(e, "Could not move the files"));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => (v ? onOpenChange(true) : close())}>
      <FitDialogContent className="max-w-md" onClose={close}>
        <DialogHeader>
          <DialogTitle>Move to folder</DialogTitle>
          <p className="text-sm text-muted-foreground">
            Move {summary} into any folder under the chosen folder. Nothing is overwritten.
          </p>
        </DialogHeader>
        <div className="space-y-2">
          {root !== undefined && map ? (
            <FolderPicker
              label="Move to"
              top={root}
              topName={redact ? REDACTED_FOLDER : baseName(root)}
              folders={map}
              all={folders}
              value={dest}
              onChange={(path) => {
                setSubmitError("");
                onDest(path);
              }}
              blocked={(path) => (path === currentPath ? "The files are already here" : undefined)}
              nameOf={redact ? () => REDACTED_FOLDER : undefined}
              disabled={submitting}
            />
          ) : (
            <div className="flex h-64 items-center justify-center">
              {loadError ? (
                <p className="text-sm text-destructive">{loadError}</p>
              ) : (
                <Loader2
                  className="h-4 w-4 animate-spin text-muted-foreground"
                  aria-label="Loading folders"
                />
              )}
            </div>
          )}
          {map && loadError && <p className="text-xs text-destructive">{loadError}</p>}
          {submitError && <p className="text-xs text-destructive">{submitError}</p>}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={close} disabled={submitting}>
            Cancel
          </Button>
          <Button type="button" onClick={() => void submit()} disabled={!ready || submitting}>
            {submitting ? (
              <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
            ) : (
              <FolderOutput className="mr-2 h-3.5 w-3.5" />
            )}
            Move here
          </Button>
        </DialogFooter>
      </FitDialogContent>
    </Dialog>
  );
}
