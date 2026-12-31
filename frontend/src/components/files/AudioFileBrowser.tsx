import type { ReactNode } from "react";
import { Trash2 } from "lucide-react";
import { FileList, type FileColumn, type ListSort } from "@/components/files/FileList";
import type { RowAction } from "@/components/RowMenu";
import { formatBitrate, formatDuration } from "@/lib/format";
import type { AudioFile } from "@/types/audio";
import type { FileJob } from "@/types/jobFile";

const COLUMNS: FileColumn<AudioFile>[] = [
  {
    label: "Codec",
    width: "w-16",
    from: "md",
    sort: "codec",
    cell: (f) => (f.codec_name ? f.codec_name.toUpperCase() : "—"),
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
    cell: (f) => (f.bitrate ? formatBitrate(f.bitrate) : "—"),
  },
];

/**
 * The open folder's audio files as a selectable list (audio has no thumbnails, so no grid).
 * Props-in, callbacks-out, like `VideoFileBrowser`.
 */
export function AudioFileBrowser({
  items,
  scrollElement,
  selected,
  onToggle,
  onPlay,
  marquee,
  listHeader,
  trailing,
  sort,
  onDelete,
  selecting,
  jobs,
}: {
  sort?: ListSort;
  /** The page's select mode, on or off; left out where a click always selects. */
  selecting?: boolean;
  /** Shows on each file what a job is doing to it, or did; left out where the page says it. */
  jobs?: { onUndo: (job: FileJob) => Promise<void> };
  items: AudioFile[];
  scrollElement: HTMLElement | null;
  selected: ReadonlySet<number>;
  onToggle: (id: number) => void;
  onPlay: (file: AudioFile) => void;
  /** Drag-to-select handlers (`marqueeProps` from `useSelection`). */
  marquee: {
    onMarqueeStart: (additive: boolean) => void;
    onMarquee: (keys: readonly (string | number)[]) => void;
  };
  /**
   * A page's own extras. `listHeader` alone swaps the list to the row's plain codec, duration
   * and size cells, with `trailing` after them (Compress's estimate).
   */
  listHeader?: ReactNode;
  trailing?: (file: AudioFile) => ReactNode;
  /** Adds Delete to each file's menu. Only the Files page deletes from here. */
  onDelete?: (file: AudioFile) => void;
}) {
  const actions = (f: AudioFile): RowAction[] | undefined =>
    onDelete && [{ label: "Delete", icon: Trash2, onSelect: () => onDelete(f), destructive: true }];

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
      listHeader={listHeader}
      trailing={trailing}
      narrowTrailing
      selecting={selecting}
      jobs={jobs && { kind: "audio", ...jobs }}
    />
  );
}
