import type { ReactNode } from "react";
import { Trash2 } from "lucide-react";
import type { RowAction } from "@/components/RowMenu";
import {
  FileGridCard,
  FileListHeader,
  FileListRow,
  FileRowName,
} from "@/components/FileSelectGrid";
import { RelativeTime } from "@/components/RelativeTime";
import { VideoThumbnail } from "@/components/VideoThumbnail";
import { VirtualizedGrid } from "@/components/VirtualizedGrid";
import { useStackedList } from "@/hooks/useStackedList";
import { formatBitrate, formatDuration, formatSize, formatUnixDate } from "@/lib/format";
import type { VideoFile } from "@/types/file";

// Real heights of the shared card footer and list row, as Organize's browser uses them.
const CARD_CHROME = 48;
const ROW_HEIGHT = 50;
const STACKED_ROW_HEIGHT = 80;

const CELL = "shrink-0 text-right tabular-nums text-xs text-muted-foreground font-mono";

/**
 * Secondary columns drop away on a narrow desktop window so the name stays readable. A stacked
 * row puts them all under the name, where there is room.
 */
function VideoColumns({ file }: { file: VideoFile }) {
  return (
    <>
      <span role="cell" className={`hidden md:block stacked:block w-16 ${CELL}`}>
        {file.codec_name ? file.codec_name.toUpperCase() : "—"}
      </span>
      <span role="cell" className={`hidden md:block stacked:block w-20 ${CELL}`}>
        {file.file_width && file.file_height ? `${file.file_width}×${file.file_height}` : "—"}
      </span>
      <span
        role="cell"
        className={`hidden lg:block stacked:block w-14 ${CELL} stacked:after:content-['_fps']`}
      >
        {file.file_fps != null ? file.file_fps.toFixed(2) : "—"}
      </span>
      <span role="cell" className={`w-16 ${CELL}`}>
        {formatDuration(file.duration)}
      </span>
      <span role="cell" className={`hidden md:block stacked:block w-20 ${CELL}`}>
        {file.video_bitrate ? formatBitrate(file.video_bitrate) : "—"}
      </span>
      {/* Stacked, no header stands over a date to say which one it is. */}
      <span
        role="cell"
        className={`hidden lg:block stacked:block w-24 ${CELL} stacked:before:content-['content:_']`}
      >
        {formatUnixDate(file.file_date)}
      </span>
      <span
        role="cell"
        className={`hidden lg:block stacked:block w-24 ${CELL} stacked:before:content-['modified:_']`}
      >
        <RelativeTime unix={file.file_mtime} fallback="—" inControl />
      </span>
      <span
        role="cell"
        className="w-16 shrink-0 text-right tabular-nums text-xs text-muted-foreground"
      >
        {formatSize(file.size)}
      </span>
    </>
  );
}

function VideoListHeader() {
  return (
    <div role="row">
      <FileListHeader className="px-3 py-2 bg-muted/40 text-xs text-muted-foreground uppercase tracking-wider rounded-t-lg">
        <div role="columnheader" className="flex-1">
          Filename
        </div>
        <div role="columnheader" className="hidden md:block stacked:block w-16 shrink-0 text-right">
          Codec
        </div>
        <div role="columnheader" className="hidden md:block stacked:block w-20 shrink-0 text-right">
          Resolution
        </div>
        <div role="columnheader" className="hidden lg:block stacked:block w-14 shrink-0 text-right">
          FPS
        </div>
        <div role="columnheader" className="w-16 shrink-0 text-right">
          Duration
        </div>
        <div role="columnheader" className="hidden md:block stacked:block w-20 shrink-0 text-right">
          Bitrate
        </div>
        <div role="columnheader" className="hidden lg:block stacked:block w-24 shrink-0 text-right">
          Content date
        </div>
        <div role="columnheader" className="hidden lg:block stacked:block w-24 shrink-0 text-right">
          Date modified
        </div>
        <div role="columnheader" className="w-16 shrink-0 text-right">
          Size
        </div>
      </FileListHeader>
    </div>
  );
}

/**
 * The open folder's video files as a selectable grid or list, virtualised against the page's own
 * scroller (`scrollElement`) so it sits under the folder cards in one scroll. Props-in,
 * callbacks-out: the page owns the selection and the player.
 */
export function VideoFileBrowser({
  items,
  viewMode,
  cardSize,
  scrollElement,
  selected,
  onToggle,
  onPlay,
  marquee,
  cardBadge,
  listHeader,
  cells,
  trailing,
  onDelete,
}: {
  /** Adds Delete to each file's menu. Only the Files page deletes from here. */
  onDelete?: (file: VideoFile) => void;
  /**
   * A page's own extras. `cardBadge`: a corner badge on each card. `listHeader` alone swaps the
   * list to the row's plain codec, duration and size cells with `trailing` after them (Compress's
   * estimate); with `cells` too, the rows keep the name and path and show `cells` as their columns.
   */
  cardBadge?: (file: VideoFile) => ReactNode;
  listHeader?: ReactNode;
  cells?: (file: VideoFile) => ReactNode;
  trailing?: (file: VideoFile) => ReactNode;
  items: VideoFile[];
  viewMode: "grid" | "list";
  cardSize: number;
  scrollElement: HTMLElement | null;
  selected: ReadonlySet<number>;
  onToggle: (id: number) => void;
  onPlay: (file: VideoFile) => void;
  /** Drag-to-select handlers (`marqueeProps` from `useSelection`). */
  marquee: {
    onMarqueeStart: (additive: boolean) => void;
    onMarquee: (keys: readonly (string | number)[]) => void;
  };
}) {
  const [stacked, listRef] = useStackedList(0);
  const plain = listHeader !== undefined && cells === undefined;
  const actions = (f: VideoFile): RowAction[] | undefined =>
    onDelete && [{ label: "Delete", icon: Trash2, onSelect: () => onDelete(f), destructive: true }];

  if (viewMode === "grid") {
    return (
      <VirtualizedGrid
        items={items}
        getKey={(f) => f.id}
        mode="grid"
        itemHeight={CARD_CHROME + cardSize * 0.75}
        itemAspectRatio={4 / 3}
        itemChromeHeight={CARD_CHROME}
        minColumnWidth={cardSize}
        scrollElement={scrollElement}
        {...marquee}
        renderItem={(f) => (
          <FileGridCard
            file={f}
            selected={selected.has(f.id)}
            onToggle={() => onToggle(f.id)}
            onPlay={() => onPlay(f)}
            badge={cardBadge?.(f)}
            actions={actions(f)}
          />
        )}
      />
    );
  }

  return (
    <div
      ref={listRef}
      role="table"
      aria-label="Files"
      className="overflow-hidden rounded-lg border bg-px-elevated"
    >
      {listHeader ?? <VideoListHeader />}
      <VirtualizedGrid
        items={items}
        getKey={(f) => f.id}
        mode="list"
        itemHeight={stacked ? STACKED_ROW_HEIGHT : ROW_HEIGHT}
        scrollElement={scrollElement}
        {...marquee}
        renderItem={(f) => (
          <FileListRow
            role="row"
            file={f}
            selected={selected.has(f.id)}
            onToggle={() => onToggle(f.id)}
            onPlay={() => onPlay(f)}
            thumbnail={
              <VideoThumbnail
                fileId={f.id}
                scannedAt={f.scanned_at}
                alt={f.filename}
                imgClassName="h-8 w-14 object-cover rounded"
                iconClassName="h-3.5 w-3.5 text-muted-foreground/40"
                fallbackClassName="h-8 w-14 bg-muted rounded"
              />
            }
            name={plain ? undefined : <FileRowName filename={f.filename} path={f.path} />}
            columns={plain ? undefined : cells ? cells(f) : <VideoColumns file={f} />}
            trailing={trailing?.(f)}
            actions={actions(f)}
            className="pl-3 pr-3 hover:bg-muted/20 stacked:h-20"
          />
        )}
      />
    </div>
  );
}
