import { Loader2 } from "lucide-react";
import { DirPicker } from "@/components/DirPicker";
import { FitDialogContent } from "@/components/FitDialogContent";
import { Dialog, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { errorDetail } from "@/lib/api/client";

const DESCRIPTION_ID = "ob-root-picker-description";

/**
 * Choose a folder to add as an Observatory library. The server's refusal (a folder that overlaps
 * one already added, one that does not exist) shows as its own plain-English message. Observatory
 * never changes files.
 */
export function RootPicker({
  open,
  onOpenChange,
  title = "Choose your media folder",
  onSubmit,
  pending,
  error,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title?: string;
  onSubmit: (path: string) => void;
  pending: boolean;
  /** The last failed submit, if any. */
  error: unknown;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <FitDialogContent
        role="dialog"
        aria-label={title}
        aria-describedby={DESCRIPTION_ID}
        className="max-w-md"
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <p id={DESCRIPTION_ID} className="text-sm text-muted-foreground">
            Observatory only reads this folder. It never changes your files.
          </p>
        </DialogHeader>
        {/* A disabled fieldset disables every control inside while the choice is being sent. */}
        <fieldset disabled={pending} className="min-w-0">
          <DirPicker onSelect={onSubmit} onClose={() => onOpenChange(false)} />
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
      </FitDialogContent>
    </Dialog>
  );
}
