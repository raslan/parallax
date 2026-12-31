import type { ReactNode } from "react";
import { Trash2 } from "lucide-react";
import { FileList, type FileColumn, type ListSort } from "@/components/files/FileList";
import {
  FileJobBadge,
  FileJobFooter,
  FileJobVeil,
  WithFileJob,
} from "@/components/files/FileJobState";
import type { RowAction } from "@/components/RowMenu";
import { FileGridCard } from "@/components/FileSelectGrid";
import { VideoThumbnail } from "@/components/VideoThumbnail";
import { VirtualizedGrid } from "@/components/VirtualizedGrid";
import { formatBitrate, formatDuration } from "@/lib/format";
import { isBusy } from "@/lib/jobFilesStore";
import { cn } from "@/lib/utils";
import type { FileJob } from "@/types/jobFile";
import type { VideoFile } from "@/types/file";

// Real height of the shared card footer, as Organize's browser uses it.
const CARD_CHROME = 48;

type Turn = 90 | 180 | 270;
// A picture on its side is scaled to fit its frame: 4:3 on a card, 56 by 32 in a row.
const TURNS: Record<Turn, string> = {
  90: "rotate-90 scale-75",
  180: "rotate-180",
  270: "-rotate-90 scale-75",
};
const ROW_TURNS: Record<Turn, string> = {
  90: "rotate-90 scale-57",
  180: "rotate-180",
  270: "-rotate-90 scale-57",
};

const COLUMNS: FileColumn<VideoFile>[] = [
  {
    label: "Codec",
    width: "w-16",
    from: "md",
    sort: "codec",
    cell: (f) => (f.codec_name ? f.codec_name.toUpperCase() : "—"),
  },
  {
    label: "Resolution",
    width: "w-24",
    from: "md",
    sort: "resolution",
    cell: (f) => (f.file_width && f.file_height ? `${f.file_width}×${f.file_height}` : "—"),
  },
  {
    label: "FPS",
    width: "w-14",
    from: "xl",
    sort: "fps",
    className: "stacked:after:content-['_fps']",
    cell: (f) => (f.file_fps != null ? f.file_fps.toFixed(2) : "—"),
  },
  {
    label: "Duration",
    width: "w-20",
    sort: "duration",
    cell: (f) => formatDuration(f.duration),
  },
  {
    label: "Bitrate",
    width: "w-20",
    from: "md",
    sort: "bitrate",
    cell: (f) => (f.video_bitrate ? formatBitrate(f.video_bitrate) : "—"),
  },
];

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
  sort,
  onDelete,
  selecting,
  jobs,
  place,
  turn,
}: {
  sort?: ListSort;
  /** The page's select mode, on or off; left out where a click always selects. */
  selecting?: boolean;
  /** Shows on each file what a job is doing to it, or did; left out where the page says it. */
  jobs?: { onUndo: (job: FileJob) => Promise<void> };
  /** The file's number among the picked ones, shown in its tick where their order matters. */
  place?: (file: VideoFile) => number | undefined;
  /** Turns the pictures by this many degrees, to show what a rotation would do to the files. */
  turn?: Turn;
  /** Adds Delete to each file's menu. Only the Files page deletes from here. */
  onDelete?: (file: VideoFile) => void;
  /**
   * A page's own extras. `cardBadge`: a corner badge on each card. `listHeader` alone swaps the
   * list to the row's plain codec, duration and size cells with `trailing` after them; with
   * `cells` too, the rows keep the name and path and show `cells` as their columns.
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
          <WithFileJob kind="video" file={f}>
            {(said) => {
              const job = jobs && said;
              const busy = isBusy(job);
              return (
                <FileGridCard
                  file={f}
                  selected={selected.has(f.id)}
                  selecting={selecting}
                  selectable={!busy}
                  className={job?.phase === "running" ? "border-primary" : undefined}
                  place={place?.(f)}
                  onToggle={() => onToggle(f.id)}
                  onPlay={() => onPlay(f)}
                  thumbnail={
                    <VideoThumbnail
                      fileId={f.id}
                      scannedAt={f.scanned_at}
                      alt={f.filename}
                      imgClassName={cn("w-full h-full object-cover", !job && turn && TURNS[turn])}
                    />
                  }
                  badge={busy ? undefined : job ? <FileJobBadge job={job} /> : cardBadge?.(f)}
                  overlay={<FileJobVeil job={job} name={f.filename} />}
                  footer={
                    job && job.phase !== "queued" ? (
                      <FileJobFooter job={job} codecNow={f.codec_name} onUndo={jobs?.onUndo} />
                    ) : undefined
                  }
                  actions={actions(f)}
                />
              );
            }}
          </WithFileJob>
        )}
      />
    );
  }

  return (
    <FileList
      items={items}
      scrollElement={scrollElement}
      selected={selected}
      onToggle={onToggle}
      onOpen={onPlay}
      actions={actions}
      marquee={marquee}
      columns={COLUMNS}
      sort={sort}
      contentDate={(f) => f.file_date}
      thumbnail={(f, job) => (
        <VideoThumbnail
          fileId={f.id}
          scannedAt={f.scanned_at}
          alt={f.filename}
          imgClassName={cn("h-8 w-14 object-cover rounded", !job && turn && ROW_TURNS[turn])}
          iconClassName="h-3.5 w-3.5 text-muted-foreground"
          fallbackClassName="h-8 w-14 bg-muted rounded"
        />
      )}
      listHeader={listHeader}
      cells={cells}
      trailing={trailing}
      selecting={selecting}
      jobs={jobs && { kind: "video", ...jobs }}
      place={place}
    />
  );
}
