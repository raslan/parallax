import { useState } from "react";
import { Loader2 } from "lucide-react";
import { DirPicker } from "@/components/DirPicker";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { errorCode, errorDetail } from "@/lib/api/client";

const DESCRIPTION_ID = "ob-root-picker-description";

/**
 * Choose the folder Observatory reads. Step one browses the server's folders; when the server
 * says a change needs a yes (`needs_confirm`), step two explains what is kept and asks. Any
 * other refusal shows the server's own plain-English message. Observatory never changes files.
 */
export function RootPicker({
  open,
  onOpenChange,
  current,
  onSubmit,
  pending,
  error,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The folder in use now, null when none has been chosen. */
  current: string | null;
  /** `confirm` is true only from the second step. */
  onSubmit: (path: string, confirm?: boolean) => void;
  pending: boolean;
  /** The last failed submit, if any. */
  error: unknown;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        role="dialog"
        aria-label="Choose media folder"
        aria-describedby={DESCRIPTION_ID}
        className="max-w-md"
      >
        {/* Mounted only while open, so the chosen path starts fresh each time. */}
        <PickerBody
          current={current}
          onSubmit={onSubmit}
          pending={pending}
          error={error}
          onCancel={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  );
}

function PickerBody({
  current,
  onSubmit,
  pending,
  error,
  onCancel,
}: {
  current: string | null;
  onSubmit: (path: string, confirm?: boolean) => void;
  pending: boolean;
  error: unknown;
  onCancel: () => void;
}) {
  const [path, setPath] = useState<string | null>(null);
  // Confirm was sent: the failed first try is cleared while it runs, so keep this step steady.
  const [confirmSent, setConfirmSent] = useState(false);
  const confirming =
    path !== null &&
    ((error != null && errorCode(error) === "needs_confirm") || (confirmSent && pending));

  if (confirming) {
    return (
      <>
        <DialogHeader>
          <DialogTitle>Switch to this folder?</DialogTitle>
          <p id={DESCRIPTION_ID} className="text-sm text-muted-foreground">
            This replaces the file list for the new folder. Your favorites, names and covers are
            kept; anything not found in the new folder shows as missing.
          </p>
        </DialogHeader>
        <p className="truncate font-mono text-sm" title={path}>
          {path}
        </p>
        <DialogFooter>
          <Button variant="ghost" onClick={onCancel} disabled={pending}>
            Cancel
          </Button>
          <Button
            onClick={() => {
              setConfirmSent(true);
              onSubmit(path, true);
            }}
            disabled={pending}
          >
            {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Confirm
          </Button>
        </DialogFooter>
      </>
    );
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Choose your media folder</DialogTitle>
        <p id={DESCRIPTION_ID} className="text-sm text-muted-foreground">
          Observatory only reads this folder. It never changes your files.
          {current ? ` Now using ${current}.` : ""}
        </p>
      </DialogHeader>
      {/* A disabled fieldset disables every control inside while the choice is being sent. */}
      <fieldset disabled={pending} className="min-w-0">
        <DirPicker
          initialPath={current ?? undefined}
          onSelect={(chosen) => {
            setPath(chosen);
            onSubmit(chosen);
          }}
          onClose={onCancel}
        />
      </fieldset>
      {pending && (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Starting the scan...
        </p>
      )}
      {error != null && !pending && (
        <p role="alert" className="text-sm text-destructive">
          {errorDetail(error, "Couldn't use that folder. Try another one.")}
        </p>
      )}
    </>
  );
}
