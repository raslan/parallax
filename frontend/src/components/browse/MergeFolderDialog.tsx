import { useRef, useState } from "react";
import { GitMerge, Loader2 } from "lucide-react";
import { FitDialogContent } from "@/components/FitDialogContent";
import { Button } from "@/components/ui/button";
import { Dialog, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { getErrorMessage } from "@/lib/api/client";
import type { MergePreview } from "@/types/libraryFolder";

/** Radix Select refuses "" as a value, which is how the top folder is written. */
const TOP = "/";

interface MergeFormProps {
  /** What the top folder is called. */
  topName: string;
  /** Folders it can be merged into ("" is the top folder); undefined while they load. */
  destinations: string[] | undefined;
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
  destinations,
  dest,
  onDest,
  preview,
  loading,
  loadError,
  onSubmit,
  onClose,
}: MergeFormProps) {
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
        <div className="space-y-1.5">
          <Label htmlFor="merge-dest">Merge into</Label>
          <Select
            value={dest === null ? "" : dest || TOP}
            onValueChange={(v) => {
              setSubmitError("");
              onDest(v === TOP ? "" : v);
            }}
            disabled={!destinations || submitting}
          >
            <SelectTrigger id="merge-dest">
              <SelectValue
                placeholder={destinations || loadError ? "Choose a folder" : "Loading folders…"}
              />
            </SelectTrigger>
            <SelectContent className="max-w-(--radix-select-content-available-width)">
              {destinations?.map((path) => (
                <SelectItem key={path} value={path || TOP} className="wrap-anywhere">
                  {path || `${topName} (top folder)`}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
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
