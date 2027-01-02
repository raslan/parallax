import { useMemo } from "react";
import { closestCenter, DndContext, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { useSortSensors } from "@/hooks/useSortSensors";
import type { MoveTo } from "@/lib/spliceOrder";
import type { VideoFile } from "@/types/file";
import type { SplicePreflightFile } from "@/types/splice";
import { MergeOrderRow } from "./MergeOrderRow";

export function MergeOrderList({
  files,
  foundId,
  info,
  referenceId,
  showReferencePick,
  audioPicks,
  onPickAudio,
  onMove,
  onRemove,
  onPickReference,
}: {
  files: VideoFile[];
  foundId: number | null;
  info: Map<number, SplicePreflightFile>;
  referenceId: number | null;
  showReferencePick: boolean;
  audioPicks: Record<number, number>;
  onPickAudio: (id: number, ordinal: number) => void;
  onMove: (id: number, to: MoveTo) => void;
  onRemove: (id: number) => void;
  onPickReference: (id: number) => void;
}) {
  const sensors = useSortSensors();
  const ids = useMemo(() => files.map((f) => f.id), [files]);

  function handleDragEnd({ active, over }: DragEndEvent) {
    if (over && active.id !== over.id) onMove(Number(active.id), { file: Number(over.id) });
  }

  return (
    <div className="shrink-0 overflow-hidden rounded-md border border-border">
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
        <SortableContext items={ids} strategy={verticalListSortingStrategy}>
          {files.map((f, i) => (
            <MergeOrderRow
              key={f.id}
              file={f}
              position={i + 1}
              count={files.length}
              found={f.id === foundId}
              info={info.get(f.id)}
              isReference={f.id === referenceId}
              showReferencePick={showReferencePick}
              audioPick={audioPicks[f.id]}
              onPickAudio={onPickAudio}
              onMove={onMove}
              onRemove={onRemove}
              onPickReference={onPickReference}
            />
          ))}
        </SortableContext>
      </DndContext>
    </div>
  );
}
