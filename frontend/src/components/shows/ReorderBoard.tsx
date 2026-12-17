import { closestCenter, DndContext, useDroppable, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Film } from "lucide-react";
import { DragHandle } from "@/components/DragHandle";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useSortSensors } from "@/hooks/useSortSensors";
import { NEW_SEASON_ZONE, type Column } from "@/lib/showReorder";
import { cn } from "@/lib/utils";
import type { ShowEpisode } from "@/types/shows";

const Thumb = ({ e }: { e: ShowEpisode }) =>
  e.thumbnail_url ? (
    <img
      src={e.thumbnail_url}
      alt=""
      referrerPolicy="no-referrer"
      loading="lazy"
      className="h-12 w-22 shrink-0 rounded bg-muted object-cover"
    />
  ) : (
    <div className="flex h-12 w-22 shrink-0 items-center justify-center rounded bg-muted text-muted-foreground">
      <Film className="h-4 w-4" aria-hidden />
    </div>
  );

function MovableRow({ episode: e, moved }: { episode: ShowEpisode; moved: boolean }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: e.id,
  });
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        "flex min-w-0 items-center gap-3 bg-px-surface px-3 py-2",
        isDragging && "relative z-10 shadow-lg",
      )}
    >
      <DragHandle {...attributes} {...listeners} aria-label={`Drag ${e.title || "Untitled"}`} />
      <Thumb e={e} />
      <p className="min-w-0 flex-1 truncate text-sm">{e.title || "Untitled"}</p>
      {moved && (
        <Badge variant="outline" className="shrink-0 border-primary/50 text-2xs text-primary">
          Moved
        </Badge>
      )}
    </li>
  );
}

function FixedRow({ episode: e }: { episode: ShowEpisode }) {
  return (
    <li className="flex min-w-0 items-center gap-3 px-3 py-2 opacity-60">
      <span className="w-8 shrink-0 pointer-coarse:w-11" aria-hidden />
      <Thumb e={e} />
      <p className="min-w-0 flex-1 truncate text-sm">{e.title || "Untitled"}</p>
      <Badge variant="outline" className="shrink-0 text-2xs capitalize">
        {e.state}
      </Badge>
    </li>
  );
}

function Season({
  column,
  fixed,
  origin,
  byId,
  title,
}: {
  byId: ReadonlyMap<number, ShowEpisode>;
  column: Column;
  fixed: ShowEpisode[];
  origin: ReadonlyMap<number, string>;
  title: string;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: column.key });
  return (
    <section
      aria-label={title}
      className={cn("rounded-md border border-border bg-px-surface", isOver && "border-primary/60")}
    >
      <p className="flex items-center gap-2 border-b border-border/50 px-3 py-2 text-sm font-medium">
        <span className="min-w-0 truncate">{title}</span>
        <span className="ml-auto shrink-0 text-xs font-normal text-muted-foreground tabular-nums">
          {column.ids.length + fixed.length}
        </span>
      </p>
      <ul ref={setNodeRef} className="min-h-12 divide-y divide-border/50">
        <SortableContext items={column.ids} strategy={verticalListSortingStrategy}>
          {column.ids.map((id) => {
            const e = byId.get(id);
            return e && <MovableRow key={id} episode={e} moved={origin.get(id) !== column.key} />;
          })}
        </SortableContext>
        {fixed.map((e) => (
          <FixedRow key={e.id} episode={e} />
        ))}
        {column.ids.length + fixed.length === 0 && (
          <li className="px-3 py-3 text-xs text-muted-foreground">Nothing left in this season.</li>
        )}
      </ul>
    </section>
  );
}

function NewSeasonZone() {
  const { setNodeRef, isOver } = useDroppable({ id: NEW_SEASON_ZONE });
  return (
    <div
      ref={setNodeRef}
      className={cn(
        "rounded-md border border-dashed border-border px-3 py-4 text-center text-sm text-muted-foreground pointer-coarse:py-6",
        isOver && "border-primary/60 text-foreground",
      )}
    >
      Drop here to start a new season
    </div>
  );
}

/** The staged order: drag filed episodes within a season or into another. Nothing is saved here. */
export function ReorderBoard({
  layout,
  episodes: all,
  origin,
  changes,
  busy,
  onDrop,
  onSave,
  onDiscard,
}: {
  layout: Column[];
  episodes: ShowEpisode[];
  origin: ReadonlyMap<number, string>;
  changes: number;
  busy: boolean;
  onDrop: (activeId: number, overId: number | string) => void;
  onSave: () => void;
  onDiscard: () => void;
}) {
  const sensors = useSortSensors();
  const byId = new Map(all.map((e) => [e.id, e]));
  const handle = (ev: DragEndEvent) => {
    if (ev.over && ev.active.id !== ev.over.id) onDrop(Number(ev.active.id), ev.over.id);
  };
  const fixedIn = (season: number | null) =>
    all.filter((e) => e.season === season && e.state !== "filed");
  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">
        Drag the grip to set the order. Nothing changes on disk until you save. Videos still
        downloading, held or missing stay where they are. Future videos are added after the ones
        already in their season, whatever order you set here.
      </p>
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handle}>
        <div className="space-y-3">
          {layout.map((c) => (
            <Season
              key={c.key}
              column={c}
              byId={byId}
              fixed={fixedIn(c.season)}
              origin={origin}
              title={c.season == null ? "New season" : `Season ${c.season}`}
            />
          ))}
          <NewSeasonZone />
        </div>
      </DndContext>
      <div className="sticky bottom-2 z-10 flex flex-wrap items-center gap-2 rounded-md border border-border bg-px-surface p-2 shadow-lg">
        <span className="px-1 text-sm tabular-nums">
          {changes === 0 ? "No changes yet" : `${changes} ${changes === 1 ? "change" : "changes"}`}
        </span>
        <div className="ml-auto flex gap-2">
          <Button
            variant="ghost"
            onClick={onDiscard}
            disabled={busy}
            className="pointer-coarse:h-11"
          >
            {changes === 0 ? "Done" : "Discard"}
          </Button>
          <Button onClick={onSave} disabled={busy || changes === 0} className="pointer-coarse:h-11">
            Save order
          </Button>
        </div>
      </div>
    </div>
  );
}
