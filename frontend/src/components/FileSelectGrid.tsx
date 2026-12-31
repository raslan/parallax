import type { ReactNode } from "react";
import { SHAPE_CLASS, type CardShape } from "@/lib/fileCard";
import { Check, Play, ArrowUpDown } from "lucide-react";
import { SortDirIcon } from "@/components/SortDir";
import { FavoriteMark } from "@/components/FavoriteMark";
import { IconButton } from "@/components/IconButton";
import { RowContextMenu, RowMoreMenu, type RowAction } from "@/components/RowMenu";
import { buildRowActions } from "@/lib/rowActions";
import { Checkbox } from "@/components/ui/checkbox";
import { VideoThumbnail } from "@/components/VideoThumbnail";
import { useFileClick } from "@/hooks/useFileClick";
import { cn } from "@/lib/utils";
import { formatSize, formatDuration } from "@/lib/format";

export type SortDir = "asc" | "desc";

/**
 * On a page with a select mode: whether it is on. A click then selects, and otherwise opens the
 * file, a finger held on it selects it, and its mark shows on hover. Left out, a click selects.
 */
type Selecting = boolean | undefined;

const MARK_ON_HOVER =
  "opacity-0 transition-opacity focus-visible:opacity-100 group-hover:opacity-100 group-hover/row:opacity-100 touch:hidden";

/** `place` is the file's number among the picked ones, on a page where their order matters. */
const markLabel = (name: string, place: number | undefined) =>
  `Select ${name}${place === undefined ? "" : `, number ${place}`}`;

type MarkProps = {
  name: string;
  selected: boolean;
  place?: number;
  onToggle: () => void;
  className?: string;
};

function SelectMark({ name, selected, place, onToggle, className }: MarkProps) {
  return (
    <button
      type="button"
      aria-label={markLabel(name, place)}
      aria-pressed={selected}
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
      className={cn(
        "absolute top-1.5 left-1.5 z-10 h-4 w-4 rounded border-2 flex items-center justify-center transition-colors",
        // Further in on touch, so the card's clipped edge does not cut the hit area.
        "touch-target pointer-coarse:top-3 pointer-coarse:left-3 pointer-coarse:h-5 pointer-coarse:w-5",
        place !== undefined && "w-auto min-w-4 px-0.5 pointer-coarse:w-auto pointer-coarse:min-w-5",
        selected ? "bg-primary border-primary" : "bg-black/50 border-white/70",
        className,
      )}
    >
      {place !== undefined ? (
        <span className="text-3xs leading-none font-semibold text-primary-foreground tabular-nums">
          {place}
        </span>
      ) : (
        selected && <Check className="h-2.5 w-2.5 text-primary-foreground" />
      )}
    </button>
  );
}

export function FileGridCard({
  file,
  selected,
  onToggle,
  onPlay,
  badge,
  overlay,
  actions,
  thumbnail,
  footer,
  playable = true,
  selectable = true,
  selecting,
  place,
  shape = "4:3",
  className,
}: {
  file: {
    id: number;
    path?: string;
    filename: string;
    codec_name?: string | null;
    duration?: number | null;
    size: number;
    scanned_at?: string | null;
    favorite?: boolean;
  };
  selected: boolean;
  onToggle: () => void;
  onPlay: () => void;
  badge?: ReactNode;
  /** Over the picture, in a place of its own (a progress bar along its edge). */
  overlay?: ReactNode;
  /** Page-specific entries appended after Play / Copy path in the card's menu. */
  actions?: RowAction[];
  thumbnail?: ReactNode;
  footer?: ReactNode;
  playable?: boolean;
  selectable?: boolean;
  selecting?: Selecting;
  /** Shown in the tick, instead of ✓. */
  place?: number;
  /** The picture's, the same as the grid was given (`fileCardGrid`). */
  shape?: CardShape;
  /** Merged onto the card root (e.g. enter/exit animation classes). */
  className?: string;
}) {
  const menuActions = buildRowActions({
    onPlay: playable ? onPlay : undefined,
    path: file.path,
    extra: actions,
  });
  const { onClick, hold } = useFileClick({ selecting, selectable, playable, onToggle, onPlay });
  return (
    // The click is a mouse shortcut; the tick and Preview buttons are the keyboard's way.
    <RowContextMenu actions={menuActions}>
      <div
        role="presentation"
        className={cn(
          "group",
          onClick && "cursor-pointer",
          selecting !== undefined && "touch:select-none touch:[-webkit-touch-callout:none]",
          className,
        )}
        onClick={onClick}
        {...hold}
      >
        <div
          className={cn(
            SHAPE_CLASS[shape],
            "relative flex items-center justify-center overflow-hidden rounded-xl bg-muted ring-offset-background transition-shadow",
            selected
              ? "ring-2 ring-primary ring-offset-2"
              : onClick && "group-hover:ring-1 group-hover:ring-primary",
          )}
        >
          {thumbnail ?? (
            <VideoThumbnail
              fileId={file.id}
              scannedAt={file.scanned_at}
              alt={file.filename}
              imgClassName="w-full h-full object-cover"
            />
          )}

          {selectable && (
            <SelectMark
              name={file.filename}
              selected={selected}
              place={place}
              onToggle={onToggle}
              className={selecting === false ? MARK_ON_HOVER : undefined}
            />
          )}

          {badge && <div className="absolute top-1.5 right-1.5">{badge}</div>}
          {overlay}

          <div className="absolute bottom-1.5 left-1.5 opacity-100 transition-opacity md:opacity-0 md:group-hover:opacity-100 touch:opacity-100">
            <RowMoreMenu
              actions={menuActions}
              className="bg-black/60 text-white hover:bg-black/80"
            />
          </div>

          {playable && (
            <div className="absolute bottom-1.5 right-1.5 opacity-0 group-hover:opacity-100 touch:opacity-100 transition-opacity pointer-coarse:bottom-3 pointer-coarse:right-3">
              <IconButton
                label="Preview"
                onClick={(e) => {
                  e.stopPropagation();
                  onPlay();
                }}
                className="touch-target bg-black/60 hover:bg-black/80 rounded p-1 pointer-coarse:p-1.5"
              >
                <Play className="h-3.5 w-3.5 text-white" />
              </IconButton>
            </div>
          )}
        </div>

        <div className="space-y-0.5 px-0.5 pt-2">
          <div className="flex min-w-0 items-center gap-1">
            <p className="min-w-0 truncate text-sm font-medium" title={file.filename}>
              {file.filename}
            </p>
            {file.favorite && <FavoriteMark />}
          </div>
          {footer ?? (
            <div className="flex items-center gap-2 text-2xs text-muted-foreground">
              {file.codec_name && <span className="uppercase">{file.codec_name}</span>}
              <span>{formatSize(file.size)}</span>
              {file.duration != null && <span>{formatDuration(file.duration)}</span>}
            </div>
          )}
        </div>
      </div>
    </RowContextMenu>
  );
}

export function ColHeader<K extends string>({
  label,
  sortKey,
  current,
  dir,
  onSort,
  className,
}: {
  label: string;
  sortKey: K;
  current: K;
  dir: SortDir;
  onSort: (k: K) => void;
  className?: string;
}) {
  const active = current === sortKey;
  return (
    <button
      onClick={() => onSort(sortKey)}
      aria-label={`Sort by ${label}${active ? (dir === "asc" ? ", ascending" : ", descending") : ""}`}
      className={cn(
        "touch-target flex items-center gap-1 text-3xs uppercase tracking-wider text-muted-foreground hover:text-muted-foreground transition-colors",
        className,
      )}
    >
      {label}
      {active ? (
        <SortDirIcon dir={dir} className="h-3 w-3" />
      ) : (
        <ArrowUpDown className="h-3 w-3 opacity-30" />
      )}
    </button>
  );
}

/**
 * The header strip of a list of `FileListRow`s: the spacers over the checkbox and thumbnail, then
 * the page's cells, the first being the name's. A stacked row (`stacked:`, see `index.css`) puts
 * its columns under the name, so the cells here form the same block: the name's cell on its own
 * line over the names, the rest flowing under it.
 */
export function FileListHeader({
  selectable = true,
  className,
  children,
}: {
  selectable?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="@container/filelist shrink-0">
      <div className={cn("flex items-center gap-3 px-4 touch:pr-10 stacked:py-3", className)}>
        {selectable && <span className="w-4 shrink-0" />}
        <span className="w-14 shrink-0" />
        <div className="contents stacked:flex stacked:min-w-0 stacked:flex-1 stacked:flex-wrap stacked:items-center stacked:gap-x-3 stacked:gap-y-3 stacked:*:w-auto stacked:*:min-w-fit stacked:*:first:basis-full">
          {children}
        </div>
      </div>
    </div>
  );
}

export function FileRowName({ filename, path }: { filename: string; path: string }) {
  return (
    <div role="cell" className="min-w-0 flex-1 stacked:flex-none">
      <p className="truncate text-sm font-medium" title={filename}>
        {filename}
      </p>
      <p className="truncate text-xs text-muted-foreground" title={path}>
        {path}
      </p>
    </div>
  );
}

/** A row's picture, which plays the file unless there is nothing to play. */
function RowThumb({ thumbnail, onPlay }: { thumbnail: ReactNode; onPlay?: () => void }) {
  if (!onPlay) {
    return (
      <div className="relative h-8 w-14">
        {thumbnail ?? <div className="h-8 w-14 rounded bg-muted" />}
      </div>
    );
  }
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onPlay();
      }}
      title="Play"
      className="touch-target relative group/thumb block h-8 w-14"
    >
      {thumbnail ? (
        <>
          {thumbnail}
          {/* hover overlay — the thumbnail already reads as content, so the
                play glyph only appears on hover */}
          <div className="absolute inset-0 flex items-center justify-center rounded bg-black/40 opacity-0 group-hover/thumb:opacity-100 transition-opacity">
            <Play className="h-3.5 w-3.5 text-white fill-white" />
          </div>
        </>
      ) : (
        // no real thumbnail (audio) — a softly mottled placeholder (layered
        // radial gradients, no hard lines) with the play glyph always visible
        <div
          className="h-8 w-14 overflow-hidden rounded bg-muted flex items-center justify-center text-muted-foreground/70 group-hover/thumb:text-foreground transition-colors"
          style={{
            backgroundImage: [
              "radial-gradient(130% 150% at 12% 18%, color-mix(in srgb, var(--px-text-muted) 16%, transparent) 0%, transparent 58%)",
              "radial-gradient(120% 130% at 88% 82%, color-mix(in srgb, var(--px-text-muted) 11%, transparent) 0%, transparent 55%)",
              "radial-gradient(90% 100% at 60% 40%, color-mix(in srgb, var(--px-bg-elevated) 55%, transparent) 0%, transparent 60%)",
            ].join(", "),
          }}
        >
          <Play className="h-3.5 w-3.5 fill-current" />
        </div>
      )}
    </button>
  );
}

function RowCheckbox({ name, selected, place, onToggle, className }: MarkProps) {
  return (
    <span className="relative flex shrink-0">
      <Checkbox
        checked={selected}
        onCheckedChange={onToggle}
        onClick={(e) => e.stopPropagation()}
        aria-label={markLabel(name, place)}
        className={cn("touch-target shrink-0", place !== undefined && "[&_svg]:hidden", className)}
      />
      {place !== undefined && (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-0 flex items-center justify-center text-3xs leading-none font-semibold text-primary-foreground tabular-nums"
        >
          {place}
        </span>
      )}
    </span>
  );
}

function NameWith({ beside, children }: { beside: ReactNode; children: ReactNode }) {
  if (!beside) return children;
  return (
    <div className="flex min-w-0 flex-1 items-center gap-3 stacked:flex-none *:first:flex-1">
      {children}
      {beside}
    </div>
  );
}

export function FileListRow({
  file,
  role,
  name,
  selected,
  onToggle,
  onPlay,
  trailing,
  thumbnail,
  selectable = true,
  clickAction = "select",
  columns,
  className,
  actions,
  playable = true,
  bordered = false,
  selecting,
  place,
  beside,
}: {
  file: {
    id: number;
    path?: string;
    filename: string;
    codec_name?: string | null;
    duration?: number | null;
    size: number;
    favorite?: boolean;
  };
  role?: "row";
  name?: React.ReactNode;
  selected: boolean;
  onToggle: () => void;
  onPlay: () => void;
  trailing?: React.ReactNode;
  /** A `<VideoThumbnail>` node rendered inside the play button; falls back to a `bg-muted` well (audio pages). */
  thumbnail?: React.ReactNode;
  /** When false, no checkbox is rendered (e.g. AudioFiles has no selection). */
  selectable?: boolean;
  /** What a click on the row body does. Defaults to toggling selection. */
  clickAction?: "select" | "play";
  columns?: React.ReactNode;
  /** Merged onto the row root — escape hatch for e.g. a bordered card row. */
  className?: string;
  /** Page-specific entries appended after Play / Copy path in the row's menu. */
  actions?: RowAction[];
  /**
   * When false, the thumbnail is plain content (not a play button, no overlay), the
   * menu has no Play entry and `clickAction="play"` falls back to selecting.
   */
  playable?: boolean;
  /** A row that is its own card, framed on every side, not divided from its neighbours. */
  bordered?: boolean;
  selecting?: Selecting;
  /** Shown in the tick, instead of ✓. */
  place?: number;
  /** After the name and taking its room, so the columns stay under their headers. */
  beside?: ReactNode;
}) {
  const menuActions = buildRowActions({
    onPlay: playable ? onPlay : undefined,
    path: file.path,
    extra: actions,
  });
  const { onClick, hold } = useFileClick({
    selecting,
    // Without a select mode the page's own handler decides, whether or not there is a checkbox.
    selectable: selectable || selecting === undefined,
    playable,
    clickAction,
    onToggle,
    onPlay,
  });
  return (
    // The row's `stacked:` layout asks this wrapper's width. It is also the list's real child, so
    // "no line under the last row" is decided here.
    // The row click is a mouse shortcut; the checkbox and Play button are the keyboard's way.
    <div
      role="presentation"
      className={cn("@container/filelist", !bordered && "last:*:border-0")}
      onClick={(e) => {
        // The row's menu is a portal: its clicks reach here through React but are not in the row.
        if (!e.currentTarget.contains(e.target as Node)) return;
        onClick?.();
      }}
    >
      <RowContextMenu actions={menuActions}>
        <div
          role={role}
          className={cn(
            // A stacked row has a fixed height, so a meta line that wraps cannot grow the row past
            // its virtualised slot. The ⋯ button is overlaid: touch always shows it, so touch
            // keeps the right edge free for it.
            "relative group/row flex items-center gap-3 pl-4 pr-4 py-2 touch:pr-10 stacked:pr-10 stacked:h-12 stacked:py-0 border-border/50 hover:bg-muted/30 transition-colors cursor-pointer select-none",
            bordered ? "rounded-md border" : "border-b",
            selected && "bg-primary/5",
            className,
          )}
          {...hold}
        >
          {selectable && (
            <RowCheckbox
              name={file.filename}
              selected={selected}
              place={place}
              onToggle={onToggle}
              className={selecting === false ? MARK_ON_HOVER : undefined}
            />
          )}
          {/* A file in a job cannot be picked, and keeps its place in the column. */}
          {!selectable && selecting !== undefined && <span className="w-4 shrink-0" />}
          <div className="relative shrink-0">
            <RowThumb thumbnail={thumbnail} onPlay={playable ? onPlay : undefined} />
            {/* Outside the Play button, whose accessible name it would otherwise join. */}
            {file.favorite && (
              <span className="pointer-events-none absolute -right-1 -top-1 z-10 rounded-full bg-card p-0.5 leading-none">
                <FavoriteMark />
              </span>
            )}
          </div>
          {/* Columns beside the name where there is room; stacked, they would leave it none, so
            they go on a line of their own under it. */}
          <div className="contents stacked:flex stacked:min-w-0 stacked:flex-1 stacked:flex-col">
            <NameWith beside={beside}>
              {name ?? (
                <span
                  className="flex-1 stacked:flex-none text-sm font-mono truncate text-muted-foreground min-w-0"
                  title={file.path}
                >
                  {file.filename}
                </span>
              )}
            </NameWith>
            <div className="contents stacked:flex stacked:flex-wrap stacked:items-center stacked:gap-x-2 stacked:overflow-hidden stacked:*:w-auto stacked:*:min-w-6 stacked:*:text-left stacked:*:text-3xs stacked:*:leading-3">
              {columns ?? (
                <>
                  {file.codec_name && (
                    <span className="text-xs text-muted-foreground font-mono shrink-0 w-14 text-right uppercase">
                      {file.codec_name}
                    </span>
                  )}
                  <span className="text-xs text-muted-foreground shrink-0 w-14 text-right">
                    {file.duration != null ? formatDuration(file.duration) : "—"}
                  </span>
                  <span className="text-xs text-muted-foreground shrink-0 w-16 text-right font-mono">
                    {formatSize(file.size)}
                  </span>
                </>
              )}
              {trailing}
            </div>
          </div>
          {/* Overlaid so the columns (and their headers) don't shift to make room. */}
          <div className="absolute right-1 top-1/2 -translate-y-1/2 bg-card/90 opacity-100 md:opacity-0 md:group-hover/row:opacity-100 md:focus-within:opacity-100 touch:opacity-100">
            <RowMoreMenu actions={menuActions} />
          </div>
        </div>
      </RowContextMenu>
    </div>
  );
}
