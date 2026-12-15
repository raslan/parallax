import type { ReactNode } from "react";
import { FolderX } from "lucide-react";
import {
  FileGridCard,
  FileListHeader,
  FileListRow,
  FileRowName,
} from "@/components/FileSelectGrid";
import { ImageThumbnail } from "@/components/ImageThumbnail";
import { RelativeTime } from "@/components/RelativeTime";
import type { RowAction } from "@/components/RowMenu";
import { VirtualizedGrid } from "@/components/VirtualizedGrid";
import { DetectionBadge } from "@/components/images/Detections";
import { useStackedList } from "@/hooks/useStackedList";
import { formatSize, formatUnixDate } from "@/lib/format";
import type { ImageFile } from "@/types/image";

// The same heights the video twin uses.
const CARD_CHROME = 48;
const ROW_HEIGHT = 50;
const STACKED_ROW_HEIGHT = 80;

const CELL = "shrink-0 text-right tabular-nums text-xs text-muted-foreground font-mono";

const dimensions = (f: ImageFile) => (f.width && f.height ? `${f.width}×${f.height}` : "—");

/** `detections` adds their column: only when some listed image has one loaded. */
function ImageColumns({ file, detections }: { file: ImageFile; detections: boolean }) {
  return (
    <>
      {detections && (
        <span role="cell" className={`w-20 ${CELL}`}>
          {file.detections.length > 0 ? <DetectionBadge detections={file.detections} /> : "—"}
        </span>
      )}
      <span role="cell" className={`hidden md:block stacked:block w-16 ${CELL}`}>
        {file.extension ? file.extension.toUpperCase() : "—"}
      </span>
      <span role="cell" className={`w-24 ${CELL}`}>
        {dimensions(file)}
      </span>
      {/* Stacked, no header stands over a date to say which one it is. */}
      <span
        role="cell"
        className={`hidden lg:block stacked:block w-24 ${CELL} stacked:before:content-['content:_']`}
      >
        {formatUnixDate(file.exif_date)}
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

function ImageListHeader({ detections }: { detections: boolean }) {
  return (
    <div role="row">
      <FileListHeader className="px-3 py-2 bg-muted/40 text-xs text-muted-foreground uppercase tracking-wider rounded-t-lg">
        <div role="columnheader" className="flex-1">
          Filename
        </div>
        {detections && (
          <div role="columnheader" className="w-20 shrink-0 text-right">
            Detections
          </div>
        )}
        <div role="columnheader" className="hidden md:block stacked:block w-16 shrink-0 text-right">
          Format
        </div>
        <div role="columnheader" className="w-24 shrink-0 text-right">
          Resolution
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
  onQuarantine,
  marquee,
  cardBadge,
  listHeader,
  columns,
}: {
  /** A page's own extras: a corner badge on each card, and its own list header and columns. */
  cardBadge?: (file: ImageFile) => ReactNode;
  listHeader?: ReactNode;
  columns?: (file: ImageFile) => ReactNode;
  items: ImageFile[];
  viewMode: "grid" | "list";
  cardSize: number;
  scrollElement: HTMLElement | null;
  selected: ReadonlySet<number>;
  onToggle: (id: number) => void;
  onOpen: (file: ImageFile) => void;
  /** Adds Quarantine to each file's menu, on the pages that remove files from here. */
  onQuarantine?: (file: ImageFile) => void;
  marquee: {
    onMarqueeStart: (additive: boolean) => void;
    onMarquee: (keys: readonly (string | number)[]) => void;
  };
}) {
  const [stacked, listRef] = useStackedList(0);
  const anyDetections = items.some((f) => f.detections.length > 0);
  // One corner: the page's own badge, else the detection count, else the Live mark.
  const badge = (f: ImageFile) =>
    cardBadge?.(f) ??
    (f.detections.length > 0 ? <DetectionBadge detections={f.detections} /> : null);
  const actions = (f: ImageFile): RowAction[] | undefined =>
    onQuarantine && [
      { label: "Quarantine", icon: FolderX, onSelect: () => onQuarantine(f), destructive: true },
    ];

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
            onPlay={() => onOpen(f)}
            actions={actions(f)}
            badge={badge(f)}
            thumbnail={
              <ImageThumbnail
                imageId={f.id}
                scannedAt={f.scanned_at}
                alt={f.filename}
                imgClassName="w-full h-full object-cover"
                live={!badge(f) && !!f.live_clip}
              />
            }
            footer={
              <div className="flex items-center gap-2 text-3xs text-muted-foreground">
                <span className="font-mono">{dimensions(f)}</span>
                <span>{formatSize(f.size)}</span>
              </div>
            }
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
      {listHeader ?? <ImageListHeader detections={anyDetections} />}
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
            onPlay={() => onOpen(f)}
            actions={actions(f)}
            thumbnail={
              <div className="relative h-8 w-14 overflow-hidden rounded">
                <ImageThumbnail
                  imageId={f.id}
                  scannedAt={f.scanned_at}
                  alt={f.filename}
                  imgClassName="h-8 w-14 rounded object-cover"
                  iconClassName="h-3.5 w-3.5 text-muted-foreground/40"
                />
              </div>
            }
            name={<FileRowName filename={f.filename} path={f.path} />}
            columns={columns ? columns(f) : <ImageColumns file={f} detections={anyDetections} />}
            className="pl-3 pr-3 hover:bg-muted/20 stacked:h-20"
          />
        )}
      />
    </div>
  );
}
