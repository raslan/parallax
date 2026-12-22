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
import type { ShowSource, SourceRemovalPreview } from "@/types/shows";

type Choice = "keep" | "delete";

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Asks whether to keep or delete a source's videos when the source is removed. */
export function RemoveSourceDialog({
  source,
  preview,
  previewFailed = false,
  warning,
  warningError = null,
  onCancel,
  onConfirm,
}: {
  source: ShowSource | null;
  preview: SourceRemovalPreview | undefined;
  previewFailed?: boolean;
  /** Favorite warning; undefined while unknown, which blocks deleting videos. */
  warning: string | null | undefined;
  warningError?: string | null;
  onCancel: () => void;
  onConfirm: (deleteVideos: boolean) => void;
}) {
  const [choice, setChoice] = useState<Choice>("keep");
  const deleting = choice === "delete";

  return (
    <AlertDialog open={source !== null} onOpenChange={(open: boolean) => !open && onCancel()}>
      <AlertDialogContent className="max-h-(--dialog-max-h) overflow-y-auto wrap-anywhere">
        <AlertDialogHeader>
          <AlertDialogTitle>Remove this source?</AlertDialogTitle>
          <AlertDialogDescription>{source?.title} stops feeding this show.</AlertDialogDescription>
        </AlertDialogHeader>
        <ChoiceGroup<Choice>
          label="What to do with the source's videos"
          value={choice}
          onChange={setChoice}
          options={[
            { value: "keep", label: "Keep the videos" },
            { value: "delete", label: "Delete this source's videos" },
          ]}
        />
        <p className="text-sm text-muted-foreground">
          {deleting
            ? preview
              ? `This deletes ${plural(preview.videos, "video")} of this source (${plural(preview.files, "file")} on disk, with subtitles and info files) and any season left empty. Other episodes keep their numbers; nothing is renumbered. This cannot be undone.`
              : previewFailed
                ? "The videos could not be counted, so they cannot be deleted now. You can still keep them."
                : "Counting the videos…"
            : "Videos already in the show stay, and so do their files."}
        </p>
        {deleting && warning && <p className="text-sm font-medium">{warning}</p>}
        {deleting && warningError && (
          <p role="alert" className="text-sm text-muted-foreground">
            {warningError}
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel className="touch-target" onClick={onCancel}>
            Cancel
          </AlertDialogCancel>
          <AlertDialogAction
            className={cn("touch-target", buttonVariants({ variant: "destructive" }))}
            disabled={deleting && (!preview || warning === undefined)}
            onClick={() => onConfirm(deleting)}
          >
            {deleting ? "Remove and delete videos" : "Remove"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
