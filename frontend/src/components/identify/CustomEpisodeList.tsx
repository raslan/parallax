import { useEffect, useState } from "react";
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Loader2, ArrowUpDown, GripVertical } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { Checkbox } from "@/components/ui/checkbox";
import { TapHint } from "@/components/TapHint";

export interface CustomRow {
  path: string;
  episode: number;
  title: string;
}

export interface CustomSeasonGroup {
  seasonNumber: number;
  folderName: string | null;
  rows: CustomRow[];
}

interface CustomEpisodeListProps {
  groups: CustomSeasonGroup[];
  onTitleEdit: (path: string, value: string) => void;
  onReorder: (fromPath: string, toPath: string) => void;
  onSetEpisode: (path: string, episode: number) => void;
  onSort: (by: "name" | "date" | "added") => void;
  onReverse: () => void;
  genericTitles: boolean;
  onGenericTitlesChange: (v: boolean) => void;
  groupFoldersAsSeasons: boolean;
  onGroupFoldersAsSeasonsChange: (v: boolean) => void;
  showFoldersAsSeasonsToggle: boolean;
  activeSort: "name" | "date" | "added" | "manual";
  datesLoading: boolean;
  datesUnavailable: boolean;
  onSeasonNumberChange: (folderName: string | null, n: number) => void;
  onSeasonReorder: (from: string | null, to: string | null) => void;
  duplicateSeasons: number[];
}

const SORTS = [
  { key: "name", label: "Name" },
  { key: "added", label: "Added" },
  { key: "date", label: "Upload date" },
] as const;

function filename(path: string): string {
  return path.split("/").pop() ?? path;
}

function EpisodeNumberInput({
  season,
  episode,
  max,
  onCommit,
}: {
  season: number;
  episode: number;
  max: number;
  onCommit: (n: number) => void;
}) {
  const [draft, setDraft] = useState(String(episode));
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDraft(String(episode));
  }, [episode]);

  function commit() {
    const n = Math.min(max, Math.max(1, parseInt(draft, 10) || episode));
    if (n !== episode) onCommit(n);
    setDraft(String(n));
  }

  return (
    <label
      className="flex shrink-0 items-center gap-1 font-mono text-xs font-medium text-muted-foreground"
      title="Set this file's episode number (shifts the rest within its season)"
    >
      S{String(season).padStart(2, "0")}E
      <input
        type="number"
        min={1}
        max={max}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onFocus={(e) => e.currentTarget.select()}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
        className="w-14 rounded-md border border-primary/40 bg-px-elevated px-2 py-1 text-center text-sm font-semibold text-foreground transition-colors hover:border-primary focus:border-primary focus:outline-hidden focus:ring-1 focus:ring-primary"
      />
    </label>
  );
}

function SortableRow({
  row,
  season,
  max,
  genericTitles,
  onTitleEdit,
  onSetEpisode,
}: {
  row: CustomRow;
  season: number;
  max: number;
  genericTitles: boolean;
  onTitleEdit: (path: string, value: string) => void;
  onSetEpisode: (path: string, episode: number) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: row.path,
  });
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      // Below `sm` the title and file name take a line of their own: beside the rest they have
      // no room.
      className={`flex flex-wrap items-center gap-3 border-b border-border bg-(--px-bg-base) px-3 py-2.5 last:border-0 sm:flex-nowrap ${
        isDragging ? "relative z-10 shadow-lg" : ""
      }`}
    >
      <button
        type="button"
        {...attributes}
        {...listeners}
        className="touch-target shrink-0 cursor-grab touch-none rounded p-1 text-muted-foreground transition-colors hover:text-foreground active:cursor-grabbing"
        title="Drag to reorder"
      >
        <GripVertical className="h-4 w-4" />
      </button>

      <img
        src={api.identifyThumbnailUrl(row.path)}
        alt=""
        className="h-12 w-22 shrink-0 rounded bg-muted object-cover"
        loading="lazy"
        onError={(e) => {
          (e.target as HTMLImageElement).style.display = "none";
        }}
      />

      <EpisodeNumberInput
        season={season}
        episode={row.episode}
        max={max}
        onCommit={(n) => onSetEpisode(row.path, n)}
      />

      <div className="min-w-0 flex-1 max-sm:basis-full">
        <input
          type="text"
          value={row.title}
          onChange={(e) => onTitleEdit(row.path, e.target.value)}
          disabled={genericTitles}
          className="w-full rounded-md border border-input bg-background px-2.5 py-1.5 text-sm focus:outline-hidden focus:ring-1 focus:ring-primary disabled:opacity-60"
        />
        <TapHint content={row.path}>
          <p
            className="mt-1 font-mono text-xs text-muted-foreground wrap-anywhere md:truncate"
            title={row.path}
          >
            {filename(row.path)}
          </p>
        </TapHint>
      </div>
    </div>
  );
}

function SeasonBlock({
  group,
  genericTitles,
  onTitleEdit,
  onReorder,
  onSetEpisode,
}: {
  group: CustomSeasonGroup;
  genericTitles: boolean;
  onTitleEdit: (path: string, value: string) => void;
  onReorder: (fromPath: string, toPath: string) => void;
  onSetEpisode: (path: string, episode: number) => void;
}) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  function handleDragEnd(e: DragEndEvent) {
    const { active, over } = e;
    if (over && active.id !== over.id) onReorder(String(active.id), String(over.id));
  }

  return (
    <div className="overflow-hidden rounded-md border border-border">
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
        <SortableContext
          items={group.rows.map((r) => r.path)}
          strategy={verticalListSortingStrategy}
        >
          {group.rows.map((row) => (
            <SortableRow
              key={row.path}
              row={row}
              season={group.seasonNumber}
              max={group.rows.length}
              genericTitles={genericTitles}
              onTitleEdit={onTitleEdit}
              onSetEpisode={onSetEpisode}
            />
          ))}
        </SortableContext>
      </DndContext>
    </div>
  );
}

function SeasonNumberInput({
  season,
  onCommit,
  duplicate,
}: {
  season: number;
  onCommit: (n: number) => void;
  duplicate: boolean;
}) {
  const [draft, setDraft] = useState(String(season));
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDraft(String(season));
  }, [season]);

  function commit() {
    const parsed = parseInt(draft, 10);
    const n = Number.isNaN(parsed) ? season : Math.max(0, parsed);
    if (n !== season) onCommit(n);
    setDraft(String(n));
  }

  return (
    <input
      type="number"
      min={0}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onFocus={(e) => e.currentTarget.select()}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
      }}
      title="Set this season's number (0 writes a Specials folder)"
      className={`w-14 rounded-md border bg-px-elevated px-2 py-1 text-center font-mono text-sm font-semibold text-foreground transition-colors focus:outline-hidden focus:ring-1 focus:ring-primary ${
        duplicate
          ? "border-destructive"
          : "border-primary/40 hover:border-primary focus:border-primary"
      }`}
    />
  );
}

function SeasonHeader({
  group,
  duplicate,
  onSeasonNumberChange,
}: {
  group: CustomSeasonGroup;
  duplicate: boolean;
  onSeasonNumberChange: (folderName: string | null, n: number) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: seasonKey(group.folderName),
  });
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`flex items-center gap-2 ${isDragging ? "relative z-10" : ""}`}
    >
      <button
        type="button"
        {...attributes}
        {...listeners}
        className="touch-target shrink-0 cursor-grab touch-none rounded p-1 text-muted-foreground transition-colors hover:text-foreground active:cursor-grabbing"
        title="Drag to reorder seasons"
      >
        <GripVertical className="h-4 w-4" />
      </button>
      <span className="text-xs font-medium uppercase tracking-widest text-muted-foreground">
        Season
      </span>
      <SeasonNumberInput
        season={group.seasonNumber}
        duplicate={duplicate}
        onCommit={(n) => onSeasonNumberChange(group.folderName, n)}
      />
      {group.folderName && (
        <span className="min-w-0 truncate text-xs normal-case tracking-normal text-muted-foreground/70">
          {group.folderName}
        </span>
      )}
      {duplicate && <span className="text-xs font-medium text-destructive">number used twice</span>}
    </div>
  );
}

/** A stable drag id for a season header — the loose-files group has no folder name. */
function seasonKey(folderName: string | null): string {
  return folderName === null ? "\u0000loose" : folderName;
}

export function CustomEpisodeList({
  groups,
  onTitleEdit,
  onReorder,
  onSetEpisode,
  onSort,
  onReverse,
  genericTitles,
  onGenericTitlesChange,
  groupFoldersAsSeasons,
  onGroupFoldersAsSeasonsChange,
  showFoldersAsSeasonsToggle,
  activeSort,
  datesLoading,
  datesUnavailable,
  onSeasonNumberChange,
  onSeasonReorder,
  duplicateSeasons,
}: CustomEpisodeListProps) {
  const totalCount = groups.reduce((n, g) => n + g.rows.length, 0);
  const grouped = groupFoldersAsSeasons && groups.length > 1;
  const seasonSensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  function handleSeasonDragEnd(e: DragEndEvent) {
    const { active, over } = e;
    if (!over || active.id === over.id) return;
    const keyToFolder = new Map(groups.map((g) => [seasonKey(g.folderName), g.folderName]));
    onSeasonReorder(
      keyToFolder.get(String(active.id)) ?? null,
      keyToFolder.get(String(over.id)) ?? null,
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-sm text-muted-foreground">
          <span className="font-mono font-medium text-foreground">{totalCount}</span> episode
          {totalCount === 1 ? "" : "s"}
          {grouped && <span className="ml-1.5 font-mono">· {groups.length} seasons</span>}
        </p>
        <div className="ml-auto flex flex-wrap items-center gap-2 max-sm:basis-full">
          {showFoldersAsSeasonsToggle && (
            <label className="flex items-center gap-1.5 text-xs text-muted-foreground pointer-coarse:min-h-11">
              <Checkbox
                checked={groupFoldersAsSeasons}
                onCheckedChange={(c) => onGroupFoldersAsSeasonsChange(c === true)}
              />
              Folders are seasons
            </label>
          )}
          <label className="flex items-center gap-1.5 text-xs text-muted-foreground pointer-coarse:min-h-11">
            <Checkbox
              checked={genericTitles}
              onCheckedChange={(c) => onGenericTitlesChange(c === true)}
            />
            Generic titles
          </label>
          {/* One unit, so "Sort" never wraps away from what it names. */}
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground">Sort</span>
            <div className="flex overflow-hidden rounded-md border border-border text-xs">
              {SORTS.map(({ key, label }) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => onSort(key)}
                  disabled={key === "date" && datesLoading}
                  className={`flex items-center gap-1.5 px-2.5 py-1 transition-colors pointer-coarse:min-h-11 ${
                    activeSort === key ? "bg-primary text-primary-foreground" : "hover:bg-accent"
                  }`}
                >
                  {key === "date" && datesLoading && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  )}
                  {label}
                </button>
              ))}
            </div>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={onReverse}
              className="gap-1.5 pointer-coarse:h-11"
            >
              <ArrowUpDown className="h-3.5 w-3.5" />
              Reverse
            </Button>
          </div>
        </div>
      </div>

      {datesUnavailable && (
        <p className="text-xs text-muted-foreground">
          No upload dates are embedded in these files — sort by name, drag, or set numbers by hand.
        </p>
      )}

      <div className="space-y-4">
        {groupFoldersAsSeasons && groups.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 rounded-md bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
            <span>
              Drag a season heading to reorder. Type a number to renumber (0 is Specials).
            </span>
          </div>
        )}
        {duplicateSeasons.length > 0 && (
          <p className="text-xs font-medium text-destructive">
            Season {duplicateSeasons.map((n) => String(n).padStart(2, "0")).join(", ")} is used more
            than once. Give each season its own number before previewing.
          </p>
        )}
        {groupFoldersAsSeasons && groups.length > 1 ? (
          <DndContext
            sensors={seasonSensors}
            collisionDetection={closestCenter}
            onDragEnd={handleSeasonDragEnd}
          >
            <SortableContext
              items={groups.map((g) => seasonKey(g.folderName))}
              strategy={verticalListSortingStrategy}
            >
              {groups.map((group) => (
                <div key={seasonKey(group.folderName)} className="space-y-1.5">
                  <SeasonHeader
                    group={group}
                    duplicate={duplicateSeasons.includes(group.seasonNumber)}
                    onSeasonNumberChange={onSeasonNumberChange}
                  />
                  <SeasonBlock
                    group={group}
                    genericTitles={genericTitles}
                    onTitleEdit={onTitleEdit}
                    onReorder={onReorder}
                    onSetEpisode={onSetEpisode}
                  />
                </div>
              ))}
            </SortableContext>
          </DndContext>
        ) : (
          groups.map((group) => (
            <div key={seasonKey(group.folderName)} className="space-y-1.5">
              {groupFoldersAsSeasons && (
                <SeasonHeader
                  group={group}
                  duplicate={false}
                  onSeasonNumberChange={onSeasonNumberChange}
                />
              )}
              <SeasonBlock
                group={group}
                genericTitles={genericTitles}
                onTitleEdit={onTitleEdit}
                onReorder={onReorder}
                onSetEpisode={onSetEpisode}
              />
            </div>
          ))
        )}
      </div>
    </div>
  );
}
