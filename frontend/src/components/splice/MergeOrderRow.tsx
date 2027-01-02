import { memo } from "react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ChevronDown, ChevronUp, Star, X } from "lucide-react";
import { DragHandle } from "@/components/DragHandle";
import { FavoriteMark } from "@/components/FavoriteMark";
import { OrderNumberInput } from "@/components/OrderNumberInput";
import type { VideoFile } from "@/types/file";
import type { SplicePreflightFile } from "@/types/splice";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tip } from "@/components/Tip";
import { VideoThumbnail } from "@/components/VideoThumbnail";
import { TapHint } from "@/components/TapHint";
import { formatDuration } from "@/lib/format";
import type { MoveTo } from "@/lib/spliceOrder";
import { cn } from "@/lib/utils";
import { MergeAudioPick } from "./MergeAudioPick";

interface FileProps {
  file: VideoFile;
  info: SplicePreflightFile | undefined;
  audioPick: number | undefined;
  onPickAudio: (id: number, ordinal: number) => void;
}

interface ActionProps {
  isReference: boolean;
  showReferencePick: boolean;
  onMove: (id: number, to: MoveTo) => void;
  onRemove: (id: number) => void;
  onPickReference: (id: number) => void;
}

/**
 * Every step of a drag and every new place redraws the rows, so what neither changes (`RowFile`,
 * `RowActions`) is kept apart and memoised, and callbacks must stay the same between renders.
 */
export const MergeOrderRow = memo(function MergeOrderRow({
  file,
  position,
  count,
  found,
  info,
  audioPick,
  onPickAudio,
  ...actions
}: {
  position: number;
  /** How many files the merge has. */
  count: number;
  /** The file the name box is at. */
  found: boolean;
} & FileProps &
  ActionProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: file.id,
  });
  return (
    <div
      ref={setNodeRef}
      data-merge-row={file.id}
      aria-current={found || undefined}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        "flex items-center gap-2 max-md:flex-wrap border-b border-border bg-(--px-bg-base) px-2 py-2 last:border-0",
        found && "ring-2 ring-inset ring-primary",
        isDragging && "relative z-10 shadow-lg",
      )}
    >
      <DragHandle {...attributes} {...listeners} aria-label="Drag to reorder" />
      <OrderNumberInput
        label={`Place of ${file.filename} in the merge`}
        value={position}
        max={count}
        onCommit={(place) => actions.onMove(file.id, { place })}
        // A focused number field takes the wheel as up and down: scrolling the list would move a file.
        onWheel={(e) => e.currentTarget.blur()}
        className="shrink-0 pointer-coarse:h-11"
      />
      <RowFile file={file} info={info} audioPick={audioPick} onPickAudio={onPickAudio} />
      <RowActions id={file.id} first={position === 1} last={position === count} {...actions} />
    </div>
  );
});

const RowFile = memo(function RowFile({ file, info, audioPick, onPickAudio }: FileProps) {
  return (
    <>
      <div className="relative h-9 w-16 shrink-0">
        <VideoThumbnail
          fileId={file.id}
          scannedAt={file.scanned_at}
          alt={file.filename}
          imgClassName="h-9 w-16 object-cover rounded"
          iconClassName="h-3.5 w-3.5 text-muted-foreground"
          fallbackClassName="h-9 w-16 bg-muted rounded"
        />
      </div>
      <div className="min-w-0 flex-1">
        <TapHint content={file.filename}>
          <p
            className="text-sm max-md:line-clamp-2 max-md:wrap-anywhere md:truncate"
            title={file.filename}
          >
            {file.filename}
          </p>
        </TapHint>
        <div className="mt-0.5 flex flex-wrap items-center gap-1">
          {file.favorite && <FavoriteMark />}
          <span className="text-xs tabular-nums text-muted-foreground">
            {formatDuration(file.duration)}
          </span>
          {info?.audio_tracks && (
            <MergeAudioPick
              filename={file.filename}
              tracks={info.audio_tracks}
              value={audioPick ?? info.audio_track ?? null}
              onPick={(ordinal) => onPickAudio(file.id, ordinal)}
            />
          )}
          {info?.reasons.map((r) => (
            <Badge
              key={r}
              variant="outline"
              className="border-orange-500/40 px-1.5 py-0 text-3xs text-orange-400"
            >
              {r}
            </Badge>
          ))}
        </div>
      </div>
    </>
  );
});

const RowActions = memo(function RowActions({
  id,
  first,
  last,
  isReference,
  showReferencePick,
  onMove,
  onRemove,
  onPickReference,
}: { id: number; first: boolean; last: boolean } & ActionProps) {
  return (
    <div className="ml-auto flex shrink-0 items-center gap-2 max-md:w-full max-md:justify-end">
      {(
        [
          { label: "Move up", icon: ChevronUp, by: -1, atEnd: first },
          { label: "Move down", icon: ChevronDown, by: 1, atEnd: last },
        ] as const
      ).map(({ label, icon: Icon, by, atEnd }) => (
        <Tip key={label} label={label}>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-7 w-7 shrink-0 text-muted-foreground pointer-coarse:size-11"
            onClick={() => onMove(id, { by })}
            disabled={atEnd}
            aria-label={label}
          >
            <Icon className="h-3.5 w-3.5" />
          </Button>
        </Tip>
      ))}
      {showReferencePick && (
        <Tip label={isReference ? "Reference format" : "Use as reference format"}>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="touch-target h-7 w-7 shrink-0"
            onClick={() => onPickReference(id)}
            aria-label={isReference ? "Reference format" : "Use as reference format"}
          >
            <Star
              className={cn(
                "h-3.5 w-3.5",
                isReference ? "fill-primary text-primary" : "text-muted-foreground",
              )}
            />
          </Button>
        </Tip>
      )}
      <Tip label="Remove from merge">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          // Set apart on touch screens, so its 44px hit area doesn't cover the star's.
          className="touch-target h-7 w-7 shrink-0 text-muted-foreground pointer-coarse:ml-2"
          onClick={() => onRemove(id)}
          aria-label="Remove from merge"
        >
          <X className="h-3.5 w-3.5" />
        </Button>
      </Tip>
    </div>
  );
});
