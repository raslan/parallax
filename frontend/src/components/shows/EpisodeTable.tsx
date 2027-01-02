import { useState } from "react";
import { useAutoAnimate } from "@formkit/auto-animate/react";
import { ChevronRight, Film, MoreHorizontal } from "lucide-react";
import { FavoriteMark } from "@/components/FavoriteMark";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { EMPTY_VALUE, formatDuration } from "@/lib/format";
import { isSelectable } from "@/hooks/useShowEpisodeSelection";
import { cn } from "@/lib/utils";
import type { EpisodeState, ShowEpisode } from "@/types/shows";

const BADGES: Partial<Record<EpisodeState, { label: string; className: string }>> = {
  missing: { label: "Missing", className: "border-amber-500/50 text-amber-500" },
  deleted: { label: "Deleted", className: "text-muted-foreground" },
  failed: { label: "Failed", className: "border-destructive/50 text-destructive" },
  downloading: { label: "Downloading", className: "text-primary" },
};

const code = (e: ShowEpisode) =>
  e.episode == null ? "" : `E${String(e.episode).padStart(2, "0")}`;

function matchesEpisode(e: ShowEpisode, needle: string) {
  return (
    !needle ||
    [e.title, e.uploader ?? "", e.season_title ?? ""].some((t) => t.toLowerCase().includes(needle))
  );
}

export interface EpisodeActions {
  onDelete: (e: ShowEpisode) => void;
  onRedownload: (e: ShowEpisode) => void;
  onForget: (e: ShowEpisode) => void;
}

export interface EpisodeMoves {
  /** The season numbers a video can be moved to. */
  seasons: number[];
  /** `target` null is a new season. */
  onMove: (rows: ShowEpisode[], target: number | null) => void;
  onCut: (e: ShowEpisode) => void;
}

interface MoveProps {
  moves?: EpisodeMoves;
}

function MoveItems({ episode: e, moves }: { episode: ShowEpisode; moves: EpisodeMoves }) {
  const item = "pointer-coarse:min-h-11";
  const others = moves.seasons.filter((s) => s !== e.season);
  return (
    <>
      <DropdownMenuItem className={item} onSelect={() => moves.onMove([e], null)}>
        Move to new season
      </DropdownMenuItem>
      {others.length > 0 && (
        <DropdownMenuSub>
          <DropdownMenuSubTrigger className={item}>Move to season…</DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            {others.map((s) => (
              <DropdownMenuItem key={s} className={item} onSelect={() => moves.onMove([e], s)}>
                Season {s}
              </DropdownMenuItem>
            ))}
          </DropdownMenuSubContent>
        </DropdownMenuSub>
      )}
      <DropdownMenuItem className={item} onSelect={() => moves.onCut(e)}>
        Start new season here (and all after)
      </DropdownMenuItem>
      <DropdownMenuSeparator />
    </>
  );
}

function RowMenu({
  episode: e,
  actions,
  moves,
}: { episode: ShowEpisode; actions: EpisodeActions } & MoveProps) {
  const gone = e.state === "missing" || e.state === "deleted";
  const failed = e.state === "failed";
  if (!gone && !failed && e.state !== "filed") return null;
  const label = e.title || "Untitled";
  const item = "pointer-coarse:min-h-11";
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={`Actions for ${label}`}
          className="shrink-0 pointer-coarse:size-11"
        >
          <MoreHorizontal className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {moves && e.state === "filed" && e.season != null && (
          <MoveItems episode={e} moves={moves} />
        )}
        {gone || failed ? (
          <>
            {gone && e.source_id != null && (
              <DropdownMenuItem className={item} onSelect={() => actions.onRedownload(e)}>
                Download again
              </DropdownMenuItem>
            )}
            <DropdownMenuItem className={item} onSelect={() => actions.onForget(e)}>
              Forget
            </DropdownMenuItem>
          </>
        ) : (
          <DropdownMenuItem
            className={cn("text-destructive focus:text-destructive", item)}
            onSelect={() => actions.onDelete(e)}
          >
            Delete
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export interface EpisodeSelection {
  selected: ReadonlySet<number>;
  onToggle: (id: number) => void;
  onSetMany: (ids: number[], on: boolean) => void;
}

function PickBox({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean | "indeterminate";
  onChange: () => void;
}) {
  return (
    <label className="flex shrink-0 items-center justify-center pointer-coarse:size-11">
      <Checkbox aria-label={label} checked={checked} onCheckedChange={onChange} />
    </label>
  );
}

const groupState = (rows: ShowEpisode[], selected: ReadonlySet<number>) => {
  const n = rows.filter((e) => selected.has(e.id)).length;
  return n === 0 ? false : n === rows.length ? true : ("indeterminate" as const);
};

function EpisodeRow({
  episode: e,
  actions,
  moves,
  selection,
}: {
  episode: ShowEpisode;
  actions: EpisodeActions | undefined;
  selection?: EpisodeSelection;
} & MoveProps) {
  const badge = BADGES[e.state];
  const meta = e.duration == null ? EMPTY_VALUE : formatDuration(e.duration);
  const picked = selection?.selected.has(e.id) ?? false;
  return (
    <li
      className={cn(
        "flex min-w-0 items-center gap-3 px-3 py-2",
        (e.state === "deleted" || e.state === "missing") && "opacity-70",
        picked && "bg-primary/10",
      )}
    >
      {selection &&
        (isSelectable(e) ? (
          <PickBox
            label={`Select ${e.title || "Untitled"}`}
            checked={picked}
            onChange={() => selection.onToggle(e.id)}
          />
        ) : (
          <span className="w-4 shrink-0 pointer-coarse:w-11" aria-hidden />
        ))}
      {e.thumbnail_url ? (
        <img
          src={e.thumbnail_url}
          alt=""
          referrerPolicy="no-referrer"
          loading="lazy"
          className="h-12 w-22 shrink-0 rounded bg-muted object-cover"
          onError={(ev) => {
            (ev.target as HTMLImageElement).style.display = "none";
          }}
        />
      ) : (
        <div className="flex h-12 w-22 shrink-0 items-center justify-center rounded bg-muted text-muted-foreground">
          <Film className="h-4 w-4" aria-hidden />
        </div>
      )}
      <span className="w-9 shrink-0 font-mono text-xs font-medium text-muted-foreground stacked:hidden">
        {code(e)}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-1">
          <p className="min-w-0 truncate text-sm wrap-anywhere">{e.title || "Untitled"}</p>
          {e.favorite && <FavoriteMark />}
        </div>
        {e.state === "failed" && e.last_error && (
          <p className="text-xs text-destructive wrap-anywhere">{e.last_error}</p>
        )}
        <p className="mt-0.5 hidden items-center gap-1.5 font-mono text-xs text-muted-foreground tabular-nums stacked:flex">
          <span>{code(e)}</span>
          <span>· {meta}</span>
        </p>
      </div>
      {badge && (
        <Badge variant="outline" className={cn("shrink-0 text-2xs", badge.className)}>
          {badge.label}
        </Badge>
      )}
      <span className="w-14 shrink-0 text-right font-mono text-xs text-muted-foreground tabular-nums stacked:hidden">
        {meta}
      </span>
      {actions && <RowMenu episode={e} actions={actions} moves={moves} />}
    </li>
  );
}

/** Episodes grouped by season. Filtering only hides rows; which seasons are folded stays put. */
export function EpisodeTable({
  episodes,
  query,
  onDelete,
  onRedownload,
  onForget,
  moves,
  selection,
}: {
  episodes: ShowEpisode[];
  query: string;
  selection?: EpisodeSelection;
} & Partial<EpisodeActions> &
  MoveProps) {
  const actions =
    onDelete && onRedownload && onForget ? { onDelete, onRedownload, onForget } : undefined;
  const [closed, setClosed] = useState<ReadonlySet<number>>(new Set());
  const [listRef] = useAutoAnimate<HTMLDivElement>();
  const needle = query.trim().toLowerCase();
  const seasons = new Map<number, ShowEpisode[]>();
  const unfiled: ShowEpisode[] = [];
  for (const e of episodes) {
    if (!matchesEpisode(e, needle)) continue;
    if (e.season == null) unfiled.push(e);
    else seasons.set(e.season, [...(seasons.get(e.season) ?? []), e]);
  }
  const ordered = [...seasons.entries()].sort(([a], [b]) => a - b);
  const pickable = [...ordered.flatMap(([, rows]) => rows), ...unfiled].filter(isSelectable);
  const setGroup = (rows: ShowEpisode[], on: boolean) =>
    selection?.onSetMany(
      rows.filter(isSelectable).map((e) => e.id),
      on,
    );
  const groupBox = (rows: ShowEpisode[], label: string) => {
    const pick = rows.filter(isSelectable);
    if (!selection || pick.length === 0) return null;
    const state = groupState(pick, selection.selected);
    return (
      <PickBox label={label} checked={state} onChange={() => setGroup(rows, state !== true)} />
    );
  };

  const toggle = (season: number, open: boolean) =>
    setClosed((prev) => {
      const next = new Set(prev);
      if (open) next.delete(season);
      else next.add(season);
      return next;
    });

  return (
    <div ref={listRef} className="@container/filelist space-y-3">
      {needle && ordered.length === 0 && unfiled.length === 0 && (
        <p className="text-sm text-muted-foreground">No episode matches that search.</p>
      )}
      {selection && pickable.length > 0 && (
        <div className="flex items-center gap-2 px-3 text-xs text-muted-foreground">
          <PickBox
            label="Select all episodes"
            checked={groupState(pickable, selection.selected)}
            onChange={() =>
              selection.onSetMany(
                pickable.map((e) => e.id),
                groupState(pickable, selection.selected) !== true,
              )
            }
          />
          Select all{needle ? " shown" : ""}
        </div>
      )}
      {ordered.map(([season, rows]) => (
        <Collapsible
          key={season}
          open={!closed.has(season)}
          onOpenChange={(open) => toggle(season, open)}
          className="rounded-md border border-border bg-px-surface"
        >
          <div className="sticky top-0 z-10 flex min-w-0 items-center gap-3 rounded-t-md border-b border-border/50 bg-px-surface px-3">
            {groupBox(rows, `Select all in season ${season}`)}
            <CollapsibleTrigger className="group flex min-w-0 flex-1 items-center gap-2 py-2 text-left text-sm font-medium pointer-coarse:min-h-11">
              <ChevronRight className="h-4 w-4 shrink-0 transition-transform group-data-[state=open]:rotate-90" />
              <span className="min-w-0 truncate">
                Season {season}
                {rows[0]?.season_title ? ` · ${rows[0].season_title}` : ""}
              </span>
              <span className="ml-auto shrink-0 text-xs font-normal text-muted-foreground tabular-nums">
                {rows.length} {rows.length === 1 ? "episode" : "episodes"}
              </span>
            </CollapsibleTrigger>
          </div>
          <CollapsibleContent>
            <ul className="divide-y divide-border/50">
              {rows.map((e) => (
                <EpisodeRow
                  key={e.id}
                  episode={e}
                  actions={actions}
                  moves={moves}
                  selection={selection}
                />
              ))}
            </ul>
          </CollapsibleContent>
        </Collapsible>
      ))}
      {unfiled.length > 0 && (
        <section className="rounded-md border border-border bg-px-surface">
          <p className="flex items-center gap-2 rounded-t-md border-b border-border/50 px-3 py-2 text-sm font-medium">
            <span className="min-w-0 truncate">Not filed yet</span>
            <span className="ml-auto shrink-0 text-xs font-normal text-muted-foreground tabular-nums">
              {unfiled.length} {unfiled.length === 1 ? "video" : "videos"}
            </span>
          </p>
          <ul className="divide-y divide-border/50">
            {unfiled.map((e) => (
              <EpisodeRow key={e.id} episode={e} actions={actions} selection={selection} />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
