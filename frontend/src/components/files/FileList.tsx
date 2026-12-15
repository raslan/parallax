import type { ReactNode } from "react";
import { FileListHeader, FileListRow, FileRowName } from "@/components/FileSelectGrid";
import { RelativeTime } from "@/components/RelativeTime";
import type { RowAction } from "@/components/RowMenu";
import { VirtualizedGrid } from "@/components/VirtualizedGrid";
import { useStackedList } from "@/hooks/useStackedList";
import { formatSize, formatUnixDate } from "@/lib/format";
import { cn } from "@/lib/utils";

const ROW_HEIGHT = 50;
const STACKED_ROW_HEIGHT = 80;

const CELL = "shrink-0 text-right tabular-nums text-xs text-muted-foreground font-mono";
// Secondary columns drop away on a narrow desktop window so the name stays readable; a stacked
// row puts them all under the name, where there is room.
const FROM = {
  md: "hidden md:block stacked:block",
  lg: "hidden lg:block stacked:block",
};

export interface FileColumn<T> {
  label: string;
  width: "w-14" | "w-16" | "w-20" | "w-24";
  /** The window width from which a desktop row shows it; always when absent. */
  from?: keyof typeof FROM;
  /** Extra cell classes, such as a stacked row's unit or label. */
  className?: string;
  cell: (file: T) => ReactNode;
}

type ListFile = Parameters<typeof FileListRow>[0]["file"] & {
  path: string;
  file_mtime: number | null;
};

/**
 * A folder's files as a selectable list, virtualised against the page's own scroller. The
 * type's own `columns` come first; content date, date modified and size follow on every type.
 */
export function FileList<T extends ListFile>({
  items,
  scrollElement,
  selected,
  onToggle,
  onOpen,
  actions,
  marquee,
  columns,
  contentDate,
  thumbnail,
  listHeader,
  cells,
  trailing,
}: {
  items: T[];
  scrollElement: HTMLElement | null;
  selected: ReadonlySet<number>;
  onToggle: (id: number) => void;
  onOpen: (file: T) => void;
  actions: (file: T) => RowAction[] | undefined;
  /** Drag-to-select handlers (`marqueeProps` from `useSelection`). */
  marquee: {
    onMarqueeStart: (additive: boolean) => void;
    onMarquee: (keys: readonly (string | number)[]) => void;
  };
  columns: FileColumn<T>[];
  contentDate: (file: T) => number | null;
  thumbnail?: (file: T) => ReactNode;
  /**
   * A page's own extras. `listHeader` alone swaps the list to the row's plain codec, duration
   * and size cells with `trailing` after them; with `cells` too, the rows keep the name and path
   * and show `cells` as their columns.
   */
  listHeader?: ReactNode;
  cells?: (file: T) => ReactNode;
  trailing?: (file: T) => ReactNode;
}) {
  const [stacked, listRef] = useStackedList(0);
  const plain = listHeader !== undefined && cells === undefined;
  const all: FileColumn<T>[] = [
    ...columns,
    {
      label: "Content date",
      width: "w-24",
      from: "lg",
      // Stacked, no header stands over a date to say which one it is.
      className: "stacked:before:content-['content:_']",
      cell: (f) => formatUnixDate(contentDate(f)),
    },
    {
      label: "Date modified",
      width: "w-24",
      from: "lg",
      className: "stacked:before:content-['modified:_']",
      cell: (f) => <RelativeTime unix={f.file_mtime} fallback="—" inControl />,
    },
  ];

  const header = (
    <div role="row">
      <FileListHeader className="px-3 py-2 bg-muted/40 text-xs text-muted-foreground uppercase tracking-wider rounded-t-lg">
        <div role="columnheader" className="flex-1">
          Filename
        </div>
        {all.map((c) => (
          <div
            key={c.label}
            role="columnheader"
            className={cn(c.from && FROM[c.from], c.width, "shrink-0 text-right")}
          >
            {c.label}
          </div>
        ))}
        <div role="columnheader" className="w-16 shrink-0 text-right">
          Size
        </div>
      </FileListHeader>
    </div>
  );

  const ownCells = (f: T) => (
    <>
      {all.map((c) => (
        <span
          key={c.label}
          role="cell"
          className={cn(c.from && FROM[c.from], c.width, CELL, c.className)}
        >
          {c.cell(f)}
        </span>
      ))}
      <span
        role="cell"
        className="w-16 shrink-0 text-right tabular-nums text-xs text-muted-foreground"
      >
        {formatSize(f.size)}
      </span>
    </>
  );

  return (
    <div
      ref={listRef}
      role="table"
      aria-label="Files"
      className="overflow-hidden rounded-lg border bg-px-elevated"
    >
      {listHeader ?? header}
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
            thumbnail={thumbnail?.(f)}
            name={plain ? undefined : <FileRowName filename={f.filename} path={f.path} />}
            columns={plain ? undefined : cells ? cells(f) : ownCells(f)}
            trailing={trailing?.(f)}
            actions={actions(f)}
            className="pl-3 pr-3 hover:bg-muted/20 stacked:h-20"
          />
        )}
      />
    </div>
  );
}
