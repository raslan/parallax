import { useEffect, useRef, useState } from "react";
import { FitDialogContent } from "@/components/FitDialogContent";
import { Dialog, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { entryAspect, thumbnailUrl, tintFor } from "@/lib/observatoryMedia";
import { ObButton } from "./ObButton";
import { Thumb } from "./Thumb";
import { cn } from "@/lib/utils";
import type { ObsEntry } from "@/types/observatory";

/** How many choices mount at once; a folder can hold thousands. */
const PAGE = 200;

/** Pick a folder's cover from its own photos and videos, or "Auto" for the automatic one. */
export function CoverPicker({
  open,
  onOpenChange,
  entries,
  rootId,
  cover,
  onChoose,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  entries: ObsEntry[];
  /** The library the entries are in (their thumbnails are read from there). */
  rootId: number;
  /** relPath of the cover the user picked; null while it is automatic (nothing is marked). */
  cover: string | null;
  onChoose: (relPath: string | null) => void;
}) {
  const choices = entries.filter((e) => e.kind !== "audio" && !e.missing);
  const choose = (relPath: string | null) => {
    onChoose(relPath);
    onOpenChange(false);
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <FitDialogContent role="dialog" aria-label="Choose cover" className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Choose cover</DialogTitle>
        </DialogHeader>
        {choices.length === 0 ? (
          <p className="text-sm text-muted-foreground">There are no photos or videos here.</p>
        ) : (
          <CoverGrid choices={choices} rootId={rootId} cover={cover} onPick={choose} />
        )}
        <div className="mt-4 flex justify-end gap-2">
          <ObButton type="button" variant="outline" onClick={() => choose(null)}>
            Auto
          </ObButton>
          <ObButton type="button" variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </ObButton>
        </div>
      </FitDialogContent>
    </Dialog>
  );
}

/**
 * The choices, a window at a time. It mounts with the dialog, so every opening starts over;
 * the window is wide enough to include the current cover.
 */
function CoverGrid({
  choices,
  rootId,
  cover,
  onPick,
}: {
  choices: ObsEntry[];
  rootId: number;
  cover: string | null;
  onPick: (relPath: string) => void;
}) {
  const at = choices.findIndex((e) => e.relPath === cover);
  const [shown, setShown] = useState(Math.ceil((at + 1) / PAGE) * PAGE || PAGE);
  const grid = useRef<HTMLDivElement>(null);
  const focusFrom = useRef<number | null>(null);

  // The button that revealed more unmounts at the end: send focus to the first new tile.
  useEffect(() => {
    if (focusFrom.current === null) return;
    grid.current?.querySelector<HTMLElement>(`[data-pick="${focusFrom.current}"]`)?.focus();
    focusFrom.current = null;
  }, [shown]);

  return (
    <div
      ref={grid}
      className="grid max-h-[60vh] grid-cols-[repeat(auto-fill,minmax(110px,1fr))] gap-2 overflow-y-auto p-0.5"
    >
      {choices.slice(0, shown).map((e, i) => {
        const src = e.missing ? null : thumbnailUrl(e.relPath, 240, rootId);
        return (
          <button
            key={e.relPath}
            type="button"
            data-pick={i}
            aria-label={e.name}
            aria-pressed={cover === e.relPath}
            onClick={() => onPick(e.relPath)}
            style={{ background: tintFor(e.relPath) }}
            className={cn(
              "aspect-4/3 overflow-hidden rounded-lg focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
              cover === e.relPath && "ring-2 ring-primary",
            )}
          >
            {src && <Thumb src={src} aspect={entryAspect(e)} />}
          </button>
        );
      })}
      {choices.length > shown && (
        <ObButton
          type="button"
          variant="outline"
          className="col-span-full"
          onClick={() => {
            focusFrom.current = shown;
            setShown(shown + PAGE);
          }}
        >
          Show more ({choices.length - shown} left)
        </ObButton>
      )}
    </div>
  );
}
