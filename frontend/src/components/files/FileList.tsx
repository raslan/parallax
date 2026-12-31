import type { ReactNode } from "react";
import {
  ColHeader,
  FileListHeader,
  FileListRow,
  FileRowName,
  type SortDir,
} from "@/components/FileSelectGrid";
import { RelativeTime } from "@/components/RelativeTime";
import { FileJobCells, FileJobFill, WithFileJob } from "@/components/files/FileJobState";
import type { RowAction } from "@/components/RowMenu";
import { VirtualizedGrid } from "@/components/VirtualizedGrid";
import { useStackedList } from "@/hooks/useStackedList";
import type { FileSort } from "@/lib/fileSort";
import { formatSize, formatUnixDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { CatalogueKind } from "@/types/catalogue";
import { isBusy } from "@/lib/jobFilesStore";
import type { FileJob } from "@/types/jobFile";

const ROW_HEIGHT = 50;
const STACKED_ROW_HEIGHT = 80;

const CELL = "shrink-0 text-right tabular-nums text-xs text-muted-foreground font-mono";
// Secondary columns drop away on a narrow desktop window so the name stays readable; a stacked
// row puts them all under the name, where there is room.
const FROM = {
  md: "hidden md:block stacked:block",
  xl: "hidden xl:block stacked:block",
};

export interface FileColumn<T> {
  label: string;
  width: "w-14" | "w-16" | "w-20" | "w-24" | "w-28";
  /** The window width from which a desktop row shows it; always when absent. */
  from?: keyof typeof FROM;
  /** Extra cell classes, such as a stacked row's unit or label. */
  className?: string;
  sort?: FileSort;
  cell: (file: T) => ReactNode;
}

export type ListSort = {
  sortKey: FileSort;
  sortDir: SortDir;
  toggleSort: (key: FileSort) => void;
};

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
  sort,
  contentDate,
  thumbnail,
  listHeader,
  cells,
  trailing,
  selecting,
  jobs,
  place,
  narrowTrailing = false,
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
  /** The page's sort: makes the list's own headers clickable. */
  sort?: ListSort;
  contentDate: (file: T) => number | null;
  thumbnail?: (file: T, job: FileJob | undefined) => ReactNode;
  /**
   * A page's own extras. `listHeader` alone swaps the list to the row's plain codec, duration
   * and size cells with `trailing` after them; with `cells` too, the rows keep the name and path
   * and show `cells` as their columns.
   */
  listHeader?: ReactNode;
  cells?: (file: T) => ReactNode;
  trailing?: (file: T) => ReactNode;
  /** The page's select mode, on or off; left out where a click always selects. */
  selecting?: boolean;
  /** Shows on each row what a job is doing to the file, or did: in place of `trailing`, or beside
   * the name on a page without it. */
  jobs?: { kind: CatalogueKind; onUndo: (job: FileJob) => Promise<void> };
  /** `trailing` is narrower than a job's state, which then stands beside the name instead. */
  narrowTrailing?: boolean;
  /** The file's number among the picked ones, shown in its tick. */
  place?: (file: T) => number | undefined;
}) {
  const [stacked, listRef] = useStackedList(0);
  const plain = listHeader !== undefined && cells === undefined;
  const all: FileColumn<T>[] = [
    ...columns,
    {
      label: "Content date",
      width: "w-24",
      from: "xl",
      // Stacked, no header stands over a date to say which one it is.
      className: "stacked:before:content-['content:_']",
      sort: "date",
      cell: (f) => formatUnixDate(contentDate(f)),
    },
    {
      label: "Date modified",
      width: "w-28",
      from: "xl",
      className: "stacked:before:content-['modified:_']",
      sort: "modified",
      cell: (f) => <RelativeTime unix={f.file_mtime} fallback="—" inControl />,
    },
  ];

  const heading = (label: string, key?: FileSort) =>
    sort && key ? (
      <ColHeader
        label={label}
        sortKey={key}
        current={sort.sortKey}
        dir={sort.sortDir}
        onSort={sort.toggleSort}
        className={key === "name" ? undefined : "ml-auto"}
      />
    ) : (
      label
    );

  const header = (
    <div role="row">
      <FileListHeader className="px-3 py-2 bg-muted/40 text-xs text-muted-foreground uppercase tracking-wider rounded-t-lg">
        <div role="columnheader" className="flex-1">
          {heading("Filename", "name")}
        </div>
        {all.map((c) => (
          <div
            key={c.label}
            role="columnheader"
            className={cn(c.from && FROM[c.from], c.width, "shrink-0 text-right")}
          >
            {heading(c.label, c.sort)}
          </div>
        ))}
        <div role="columnheader" className="w-16 shrink-0 text-right">
          {heading("Size", "size")}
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
          <WithFileJob kind={jobs?.kind ?? "video"} file={f}>
            {(said) => {
              const job = jobs && said;
              const state = job && <FileJobCells job={job} onUndo={jobs?.onUndo} />;
              return (
                <FileListRow
                  role="row"
                  file={f}
                  selected={selected.has(f.id)}
                  selecting={selecting}
                  selectable={!isBusy(job)}
                  place={place?.(f)}
                  beside={trailing && !narrowTrailing ? undefined : state}
                  onToggle={() => onToggle(f.id)}
                  onPlay={() => onOpen(f)}
                  thumbnail={thumbnail?.(f, job)}
                  name={plain ? undefined : <FileRowName filename={f.filename} path={f.path} />}
                  columns={plain ? undefined : cells ? cells(f) : ownCells(f)}
                  trailing={
                    <>
                      {trailing &&
                        (state && narrowTrailing ? (
                          <span className="invisible contents">{trailing(f)}</span>
                        ) : (
                          (state ?? trailing(f))
                        ))}
                      <FileJobFill job={job} name={f.filename} />
                    </>
                  }
                  actions={actions(f)}
                  className="isolate pl-3 pr-3 hover:bg-muted/20 stacked:h-20"
                />
              );
            }}
          </WithFileJob>
        )}
      />
    </div>
  );
}
