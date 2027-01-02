import { closestCenter, DndContext, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { useSortSensors } from "@/hooks/useSortSensors";
import type { VideoFile } from "@/types/file";
import type { SplicePreflightFile } from "@/types/splice";
import { MergeOrderRow } from "./MergeOrderRow";

export function MergeOrderList({
  files,
  info,
  referenceId,
  showReferencePick,
  audioPicks,
  onPickAudio,
  onReorder,
  onRemove,
  onPickReference,
}: {
  files: VideoFile[];
  info: Map<number, SplicePreflightFile>;
  referenceId: number | null;
  showReferencePick: boolean;
  audioPicks: Record<number, number>;
  onPickAudio: (id: number, ordinal: number) => void;
  /** Moves one file to where another is, by their ids. */
  onReorder: (id: number, toId: number) => void;
  onRemove: (id: number) => void;
  onPickReference: (id: number) => void;
}) {
  const sensors = useSortSensors();

  function handleDragEnd(e: DragEndEvent) {
    const { active, over } = e;
    if (over && active.id !== over.id) onReorder(Number(active.id), Number(over.id));
  }

  return (
    <div className="shrink-0 overflow-hidden rounded-md border border-border">
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
        <SortableContext items={files.map((f) => f.id)} strategy={verticalListSortingStrategy}>
          {files.map((f, i) => (
            <MergeOrderRow
              key={f.id}
              file={f}
              position={i + 1}
              count={files.length}
              info={info.get(f.id)}
              isReference={f.id === referenceId}
              showReferencePick={showReferencePick}
              audioPick={audioPicks[f.id]}
              onPickAudio={(ordinal) => onPickAudio(f.id, ordinal)}
              onRemove={() => onRemove(f.id)}
              onPickReference={() => onPickReference(f.id)}
              onMoveTo={(place) => {
                const there = files[place - 1];
                if (there) onReorder(f.id, there.id);
              }}
            />
          ))}
        </SortableContext>
      </DndContext>
    </div>
  );
}
