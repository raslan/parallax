import { useState } from "react";
import { ChoiceGroup } from "@/components/ChoiceGroup";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { buttonVariants } from "@/components/ui/button-variants";
import { cn } from "@/lib/utils";
import type { ShowRemovalPreview } from "@/types/shows";

type Choice = "keep" | "delete";

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Asks whether to keep or delete a show's files when the show is deleted. */
export function DeleteShowDialog({
  open,
  name,
  preview,
  previewFailed = false,
  warning,
  warningError = null,
  pending = false,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  name: string;
  preview: ShowRemovalPreview | undefined;
  previewFailed?: boolean;
  /** Favorite warning; undefined while unknown, which blocks deleting files. */
  warning: string | null | undefined;
  warningError?: string | null;
  pending?: boolean;
  onCancel: () => void;
  onConfirm: (deleteFiles: boolean) => void;
}) {
  const [choice, setChoice] = useState<Choice>("keep");
  const deleting = choice === "delete";

  return (
    <AlertDialog open={open} onOpenChange={(next: boolean) => !next && onCancel()}>
      <AlertDialogContent className="max-h-(--dialog-max-h) overflow-y-auto wrap-anywhere">
        <AlertDialogHeader>
          <AlertDialogTitle>Delete this show?</AlertDialogTitle>
          <AlertDialogDescription>
            {name} is removed from Parallax and stops syncing.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <ChoiceGroup<Choice>
          label="What to do with the show's files"
          value={choice}
          onChange={setChoice}
          options={[
            { value: "keep", label: "Keep the files on disk" },
            { value: "delete", label: "Delete the files too" },
          ]}
        />
        <div className="space-y-2 text-sm text-muted-foreground">
          {!deleting && <p>Every file stays where it is. Only Parallax forgets the show.</p>}
          {deleting && preview && (
            <>
              <p>
                {`This deletes ${plural(preview.videos, "video")} (${plural(preview.files, "file")} on disk, with their subtitles and info files), the artwork Parallax wrote, and the empty folders left behind. This cannot be undone.`}
              </p>
              <p>
                {preview.folder_stays
                  ? "The show folder holds other files Parallax does not track, so it and those files stay."
                  : "The show folder is removed too, since nothing else is in it."}
              </p>
            </>
          )}
          {deleting && !preview && (
            <p>
              {previewFailed
                ? "The files could not be counted, so they cannot be deleted now. You can still keep them."
                : "Counting the files…"}
            </p>
          )}
          {deleting && warning && <p className="font-medium text-foreground">{warning}</p>}
          {deleting && warningError && <p role="alert">{warningError}</p>}
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel className="touch-target" onClick={onCancel}>
            Cancel
          </AlertDialogCancel>
          <AlertDialogAction
            className={cn("touch-target", buttonVariants({ variant: "destructive" }))}
            disabled={pending || (deleting && (!preview || warning === undefined))}
            onClick={() => onConfirm(deleting)}
          >
            {deleting ? "Delete show and files" : "Delete show"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
