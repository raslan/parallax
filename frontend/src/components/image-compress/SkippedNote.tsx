import { X } from "lucide-react";
import { IconButton } from "@/components/IconButton";
import { SkippedImages } from "@/components/SkippedImages";
import type { ImageFile } from "@/types/image";

/** The images a start left out, under the action row, until dismissed. */
export function SkippedNote({
  skipped,
  files,
  onDismiss,
}: {
  skipped: { id: number; reason: string }[];
  files: ImageFile[];
  onDismiss: () => void;
}) {
  return (
    <div className="relative max-w-2xl text-foreground">
      <SkippedImages skipped={skipped} files={files} />
      <IconButton
        label="Dismiss"
        onClick={onDismiss}
        className="touch-target absolute right-2 top-2 rounded p-1 text-muted-foreground hover:text-foreground"
      >
        <X className="h-3.5 w-3.5" />
      </IconButton>
    </div>
  );
}
