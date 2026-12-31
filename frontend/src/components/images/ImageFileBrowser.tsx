import type { ReactNode } from "react";
import { Trash2 } from "lucide-react";
import { FileList, type FileColumn, type ListSort } from "@/components/files/FileList";
import { FileGridCard } from "@/components/FileSelectGrid";
import { ImageThumbnail } from "@/components/ImageThumbnail";
import {
  FileJobBadge,
  FileJobFooter,
  FileJobVeil,
  WithFileJob,
} from "@/components/files/FileJobState";
import type { RowAction } from "@/components/RowMenu";
import { VirtualizedGrid } from "@/components/VirtualizedGrid";
import { DetectionBadge } from "@/components/images/Detections";
import { formatSize } from "@/lib/format";
import { isBusy } from "@/lib/jobFilesStore";
import type { ImageFile } from "@/types/image";
import type { FileJob } from "@/types/jobFile";

// The same height the video twin uses.
const CARD_CHROME = 48;

const dimensions = (f: ImageFile) => (f.width && f.height ? `${f.width}×${f.height}` : "—");

const COLUMNS: FileColumn<ImageFile>[] = [
  {
    label: "Format",
    width: "w-16",
    from: "md",
    sort: "extension",
    cell: (f) => (f.extension ? f.extension.toUpperCase() : "—"),
  },
  { label: "Resolution", width: "w-24", sort: "resolution", cell: dimensions },
];

// Shown only when some listed image has a detection loaded.
const DETECTIONS: FileColumn<ImageFile> = {
  label: "Detections",
  width: "w-20",
  cell: (f) => (f.detections.length > 0 ? <DetectionBadge detections={f.detections} /> : "—"),
};

/**
 * The image twin of `VideoFileBrowser`: the open folder's images as a selectable grid or list,
 * virtualised against the page's own scroller. Play opens the viewer.
 */
export function ImageFileBrowser({
  items,
  viewMode,
  cardSize,
  scrollElement,
  selected,
  onToggle,
  onOpen,
  onDelete,
  marquee,
  cardBadge,
  listHeader,
  columns,
  trailing,
  sort,
  selecting,
  jobs,
}: {
  sort?: ListSort;
  /** The page's select mode, on or off; left out where a click always selects. */
  selecting?: boolean;
  /** Shows on each file what a job is doing to it, or did; left out where the page says it. */
  jobs?: { onUndo: (job: FileJob) => Promise<void> };
  /** A page's own extras: a corner badge on each card, and its own list header and columns. */
  cardBadge?: (file: ImageFile) => ReactNode;
  listHeader?: ReactNode;
  columns?: (file: ImageFile) => ReactNode;
  /** The last of the page's columns: what a job says of a file takes their place. */
  trailing?: (file: ImageFile) => ReactNode;
  items: ImageFile[];
  viewMode: "grid" | "list";
  cardSize: number;
  scrollElement: HTMLElement | null;
  selected: ReadonlySet<number>;
  onToggle: (id: number) => void;
  onOpen: (file: ImageFile) => void;
  /** Adds Delete to each file's menu, on the pages that remove files from here. */
  onDelete?: (file: ImageFile) => void;
  marquee: {
    onMarqueeStart: (additive: boolean) => void;
    onMarquee: (keys: readonly (string | number)[]) => void;
  };
}) {
  // One corner: the page's own badge, else the detection count, else the Live mark.
  const badge = (f: ImageFile) =>
    cardBadge?.(f) ??
    (f.detections.length > 0 ? <DetectionBadge detections={f.detections} /> : null);
  const actions = (f: ImageFile): RowAction[] | undefined =>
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
          <WithFileJob kind="image" file={f}>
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
                  onToggle={() => onToggle(f.id)}
                  onPlay={() => onOpen(f)}
                  actions={actions(f)}
                  badge={busy ? undefined : job ? <FileJobBadge job={job} /> : badge(f)}
                  overlay={<FileJobVeil job={job} name={f.filename} />}
                  thumbnail={
                    <ImageThumbnail
                      imageId={f.id}
                      scannedAt={f.scanned_at}
                      alt={f.filename}
                      imgClassName="w-full h-full object-cover"
                      live={!job && !badge(f) && !!f.live_clip}
                    />
                  }
                  footer={
                    job && job.phase !== "queued" ? (
                      <FileJobFooter job={job} codecNow={f.extension} onUndo={jobs?.onUndo} />
                    ) : (
                      <div className="flex items-center gap-2 text-3xs text-muted-foreground">
                        <span className="font-mono">{dimensions(f)}</span>
                        <span>{formatSize(f.size)}</span>
                      </div>
                    )
                  }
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
      onOpen={onOpen}
      actions={actions}
      marquee={marquee}
      columns={items.some((f) => f.detections.length > 0) ? [DETECTIONS, ...COLUMNS] : COLUMNS}
      sort={sort}
      contentDate={(f) => f.exif_date}
      thumbnail={(f) => (
        <div className="relative h-8 w-14 overflow-hidden rounded">
          <ImageThumbnail
            imageId={f.id}
            scannedAt={f.scanned_at}
            alt={f.filename}
            imgClassName="h-8 w-14 rounded object-cover"
            iconClassName="h-3.5 w-3.5 text-muted-foreground"
          />
        </div>
      )}
      listHeader={listHeader}
      cells={columns}
      trailing={trailing}
      selecting={selecting}
      jobs={jobs && { kind: "image", ...jobs }}
    />
  );
}
