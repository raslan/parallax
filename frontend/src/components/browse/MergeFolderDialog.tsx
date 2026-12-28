import { useMemo, useRef, useState } from "react";
import { GitMerge, Loader2 } from "lucide-react";
import { FitDialogContent } from "@/components/FitDialogContent";
import { FolderPicker } from "@/components/folder-picker/FolderPicker";
import { Button } from "@/components/ui/button";
import { Dialog, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { getErrorMessage } from "@/lib/api/client";
import { folderMap } from "@/lib/folderTree";
import type { MergePreview } from "@/types/libraryFolder";

interface MergeFormProps {
  /** What the top folder is called. */
  topName: string;
  /** Every folder below the top one; undefined while they load. */
  folders: string[] | undefined;
  /** The folder being merged, as `folders` spells it. */
  source: string;
  /** Why a folder cannot be merged into. */
  blocked: (path: string) => string | undefined;
  /** "" is the top folder. */
  dest: string | null;
  onDest: (dest: string) => void;
  preview: MergePreview | undefined;
  loading: boolean;
  loadError?: string;
  /** Throws on failure; the message shows here and the dialog stays open. */
  onSubmit: () => Promise<void>;
  onClose: () => void;
}

const files = (n: number) => `${n.toLocaleString()} ${n === 1 ? "file" : "files"}`;

/** "Merge into…" for one folder card: pick where it goes and read what will happen. */
export function MergeFolderDialog({ name, ...form }: MergeFormProps & { name: string | null }) {
  const busy = useRef(false);
  const close = () => {
    if (!busy.current) form.onClose();
  };
  const submit = async () => {
    busy.current = true;
    try {
      await form.onSubmit();
    } finally {
      busy.current = false;
    }
  };

  return (
    <Dialog open={name !== null} onOpenChange={(open) => !open && close()}>
      <FitDialogContent className="max-w-md" onClose={close}>
        <DialogHeader>
          <DialogTitle>Merge folder</DialogTitle>
          <p className="text-sm text-muted-foreground wrap-anywhere">
            Everything in “{name}” moves into the folder you pick. Nothing is overwritten.
          </p>
        </DialogHeader>
        {/* Inside the content, so it starts fresh on every open. */}
        <MergeForm {...form} onSubmit={submit} />
      </FitDialogContent>
    </Dialog>
  );
}

function MergeForm({
  topName,
  folders,
  source,
  blocked,
  dest,
  onDest,
  preview,
  loading,
  loadError,
  onSubmit,
  onClose,
}: MergeFormProps) {
  const map = useMemo(() => folders && folderMap("", folders), [folders]);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");

  const submit = async () => {
    setSubmitting(true);
    setSubmitError("");
    try {
      await onSubmit();
      onClose();
    } catch (e) {
      setSubmitError(getErrorMessage(e, "Could not merge the folder"));
    } finally {
      setSubmitting(false);
    }
  };

  const error = submitError || loadError;

  return (
    <>
      <div className="space-y-3">
        {map ? (
          <FolderPicker
            label="Merge into"
            top=""
            topName={`${topName} (top folder)`}
            folders={map}
            all={folders}
            value={dest}
            start={source}
            onChange={(path) => {
              setSubmitError("");
              onDest(path);
            }}
            blocked={blocked}
            disabled={submitting}
          />
        ) : (
          !loadError && (
            <div className="flex h-64 items-center justify-center">
              <Loader2
                className="h-4 w-4 animate-spin text-muted-foreground"
                aria-label="Loading folders"
              />
            </div>
          )
        )}
        {loading && !preview && (
          <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-label="Checking" />
        )}
        {preview && (
          <ul aria-live="polite" className="space-y-1 text-sm">
            <li>{files(preview.files)} will move</li>
            {preview.renamed > 0 && (
              <li>{preview.renamed.toLocaleString()} will be renamed because the name is taken</li>
            )}
            {preview.copies && <li>This runs as a job, because it has to copy between drives.</li>}
          </ul>
        )}
        {error && <p className="text-xs text-destructive wrap-anywhere">{error}</p>}
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
          Cancel
        </Button>
        <Button type="button" onClick={() => void submit()} disabled={!preview || submitting}>
          {submitting ? (
            <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
          ) : (
            <GitMerge className="mr-2 h-3.5 w-3.5" />
          )}
          Merge
        </Button>
      </DialogFooter>
    </>
  );
}
