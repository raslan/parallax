import { useState } from "react";
import { FitDialogContent } from "@/components/FitDialogContent";
import { Button } from "@/components/ui/button";
import { Dialog, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { ImageCompressLivePhotos } from "@/types/imageCompress";
import { LivePhotoPrompt } from "./LivePhotoPrompt";

/**
 * Asked when Compress is pressed with Live Photos selected: what happens to their motion clips.
 * The choice is made here and confirmed once. `deleteNote` is set when removing the motion would
 * delete the clips for good (originals not kept), and then the confirm button says so.
 */
export function LivePhotoDialog({
  checking,
  count,
  initial,
  keepClipDisabledReason,
  fellBack,
  deleteNote,
  onConfirm,
  onClose,
}: {
  /** The clips are being looked up again: no count can be said, and nothing confirmed. */
  checking: boolean;
  count: number;
  initial: ImageCompressLivePhotos;
  keepClipDisabledReason: string | null;
  fellBack: boolean;
  deleteNote: string | null;
  onConfirm: (choice: ImageCompressLivePhotos) => void;
  onClose: () => void;
}) {
  const [value, setValue] = useState(initial);
  const deletes = value === "remove_motion" && deleteNote !== null;
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <FitDialogContent onClose={onClose}>
        <DialogHeader>
          <DialogTitle>Live Photos</DialogTitle>
        </DialogHeader>
        <div className="space-y-3 py-1">
          {!checking && (
            <>
              <LivePhotoPrompt
                count={count}
                value={value}
                onChange={setValue}
                keepClipDisabledReason={keepClipDisabledReason}
                fellBack={fellBack && value === "skip"}
              />
              {deletes && <p className="text-sm text-destructive">{deleteNote}</p>}
            </>
          )}
        </div>
        <DialogFooter className="pointer-coarse:*:h-11">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant={deletes && !checking ? "destructive" : "default"}
            disabled={checking}
            onClick={() => onConfirm(value)}
          >
            {checking ? "Checking for Live Photos…" : deletes ? "Delete and compress" : "Compress"}
          </Button>
        </DialogFooter>
      </FitDialogContent>
    </Dialog>
  );
}
