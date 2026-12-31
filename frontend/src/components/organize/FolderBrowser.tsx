import { useMemo, type ReactNode } from "react";
import { Link, type To } from "react-router";
import { ChevronRight, FolderTree, Trash2 } from "lucide-react";
import { EmptyState } from "@/components/EmptyState";
import { IconButton } from "@/components/IconButton";
import type { ViewMode } from "@/components/DataToolbar";
import { ColHeader, type SortDir } from "@/components/FileSelectGrid";
import { FoldedFolders, type FolderCollapse } from "@/components/organize/FoldedFolders";
import { FolderGrid } from "@/components/organize/FolderGrid";
import { SectionHeader } from "@/components/SectionHeader";
import { GridSkeleton, ListSkeleton } from "@/components/Skeletons";
import { VirtualizedGrid } from "@/components/VirtualizedGrid";
import { FOLDER_ROW_HEIGHT, FolderCard, type ShareBy } from "@/components/organize/FolderCard";
import { searchNames } from "@/lib/fileRows";
import { folderCardWidth } from "@/lib/organizeGrid";
import { REDACTED_FOLDER } from "@/lib/organizeRedact";
import { sortFolders, type FolderSortKey } from "@/lib/organizeSort";
import type { FolderNodeInfo, OrganizeFolder } from "@/types/organize";

const SORT_HEADERS: { value: FolderSortKey; label: string; className: string }[] = [
  { value: "name", label: "Name", className: "flex-1 min-w-0" },
  { value: "files", label: "Files", className: "w-20 shrink-0 justify-end" },
  { value: "size", label: "Size", className: "w-20 shrink-0 justify-end" },
];

/** How many rows of a long list show before "Show all". */
const LIST_ROOM = 5;

/** No folder to show: the name box hides them all, or there are none. */
function NoFolders({
  folder,
  emptyDescription,
}: {
  folder: OrganizeFolder;
  emptyDescription: string;
}) {
  const hasFiles = folder.direct.files > 0;
  if (folder.subfolders.length > 0) {
    // One line beside files, so the ones that do match stay in view below it.
    return hasFiles ? (
      <p className="text-sm text-muted-foreground">No folders match the name you typed.</p>
    ) : (
      <EmptyState
        size="sm"
        icon={FolderTree}
        title="No folders match"
        description="No folder here has the name you typed. Clear the name box to see them all."
      />
    );
  }
  // A folder with only files is not empty: the file browser below shows them.
  if (hasFiles) return null;
  return (
    <EmptyState icon={FolderTree} title="This folder is empty" description={emptyDescription} />
  );
}

/**
 * Breadcrumb + sortable folder grid/list for the open Organize folder.
 * `folder` undefined means the listing is loading (skeleton). Props-in/
 * callbacks-out: the sort (`useSort` in the page) comes in as `sortKey`/`sortDir`
 * and `onSort` (its `toggleSort`); list view shows a `ColHeader` row (the sort
 * picker lives in the page's View & Filter). `redact` swaps every folder
 * name for "Redacted folder". View mode and card size come from the page (one
 * control for folders and files); the folder cards clamp the size locally
 * (`folderCardWidth`) without touching the setting. `scrollElement` is the page
 * scroller the grid virtualises against. Breadcrumbs and folder cards are router
 * links built by `linkTo(path)` (the page keeps the open folder in the URL), so
 * Back/Forward and open-in-new-tab work.
 */
export function FolderBrowser({
  folder,
  viewMode,
  cardSize,
  scrollElement,
  sortKey,
  sortDir,
  onSort,
  linkTo,
  onDelete,
  onRename,
  onMerge,
  onDeleteOpen,
  leaving,
  redact = false,
  search = "",
  emptyDescription,
  cover,
  collapse,
}: {
  folder: OrganizeFolder | undefined;
  viewMode: ViewMode;
  cardSize: number;
  scrollElement: HTMLElement | null;
  sortKey: FolderSortKey;
  sortDir: SortDir;
  onSort: (key: FolderSortKey) => void;
  linkTo: (path: string) => To;
  onDelete?: (folder: FolderNodeInfo) => void;
  onRename?: (folder: FolderNodeInfo) => void;
  onMerge?: (folder: FolderNodeInfo) => void;
  /** Delete the open folder itself (header action); omit at the root. */
  onDeleteOpen?: () => void;
  /** Subfolder paths playing their delete exit animation. */
  leaving?: ReadonlySet<string>;
  redact?: boolean;
  /** The page's name box, where it narrows the folders too. */
  search?: string;
  /** Replaces the Organize wording of the empty-folder message. */
  emptyDescription?: string;
  /** The picture of a grid card. */
  cover?: (folder: FolderNodeInfo) => ReactNode;
  /** Keep a long grid or list of folders short until all are asked for. */
  collapse?: FolderCollapse;
}) {
  const cardWidth = folderCardWidth(cardSize);

  const sorted = useMemo(
    () =>
      folder
        ? sortFolders(
            searchNames(folder.subfolders, search, (f) => f.name),
            sortKey,
            sortDir,
          )
        : [],
    [folder, search, sortKey, sortDir],
  );

  const shareBy: ShareBy = sortKey === "size" ? "size" : "files";

  // The name box already narrows them.
  const folding = search.trim() === "" ? collapse : undefined;

  const crumbs = folder?.breadcrumbs ?? [];

  return (
    <div className="space-y-3 md:space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <nav aria-label="Folder path" className="flex min-w-0 flex-wrap items-center">
          <ol className="flex flex-wrap items-center gap-0.5 text-sm">
            {crumbs.map((c, i) => {
              const last = i === crumbs.length - 1;
              return (
                <li key={c.path} className="flex min-w-0 animate-fade-in items-center gap-0.5">
                  {i > 0 && <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
                  {last ? (
                    <span
                      aria-current="page"
                      className="min-w-0 rounded-md px-1.5 py-0.5 font-medium wrap-anywhere"
                      style={{ background: "var(--px-accent-dim)" }}
                    >
                      {redact ? REDACTED_FOLDER : c.name}
                    </span>
                  ) : (
                    <Link
                      to={linkTo(c.path)}
                      className="min-w-0 rounded-md px-1.5 py-0.5 text-muted-foreground transition-colors duration-100 wrap-anywhere hover:bg-accent hover:text-foreground focus-visible:bg-accent focus-visible:outline-hidden pointer-coarse:py-3"
                    >
                      {redact ? REDACTED_FOLDER : c.name}
                    </Link>
                  )}
                </li>
              );
            })}
          </ol>
          {onDeleteOpen && folder && (
            <IconButton
              label={`Delete ${redact ? REDACTED_FOLDER : folder.name}`}
              onClick={onDeleteOpen}
              className="ml-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border text-muted-foreground transition-colors duration-100 hover:border-destructive/50 hover:text-destructive focus-visible:border-destructive/50 focus-visible:outline-hidden pointer-coarse:h-11 pointer-coarse:w-11"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </IconButton>
          )}
        </nav>
      </div>

      {folder && folder.subfolders.length > 0 && sorted.length === 0 && (
        <SectionHeader>Folders · {sorted.length.toLocaleString()}</SectionHeader>
      )}

      {!folder ? (
        viewMode === "grid" ? (
          <GridSkeleton count={8} minColumnWidth={cardWidth} />
        ) : (
          <ListSkeleton rows={6} />
        )
      ) : sorted.length === 0 ? (
        <NoFolders
          folder={folder}
          emptyDescription={
            emptyDescription ??
            `${redact ? REDACTED_FOLDER : folder.name} has no files or subfolders that Organize can see (hidden entries are skipped).`
          }
        />
      ) : viewMode === "grid" ? (
        <FolderGrid
          folders={sorted}
          parentTotal={folder.total}
          shareBy={shareBy}
          cardWidth={cardWidth}
          scrollElement={scrollElement}
          linkTo={linkTo}
          onDelete={onDelete}
          onRename={onRename}
          onMerge={onMerge}
          leaving={leaving}
          redact={redact}
          cover={cover}
          collapse={folding}
        />
      ) : (
        <FoldedFolders folders={sorted} room={LIST_ROOM} collapse={folding} linkTo={linkTo}>
          {(rows) => (
            // The rows and the header stack by this width (`stacked:`).
            <div className="@container/filelist overflow-hidden rounded-lg border bg-px-elevated">
              <div className="flex items-center gap-3 border-b border-border/30 bg-muted/20 px-3 py-1.5 pr-20 stacked:py-3 pointer-coarse:pr-24">
                <span className="w-4 shrink-0" />
                <div className="contents stacked:flex stacked:min-w-0 stacked:flex-1 stacked:flex-wrap stacked:items-center stacked:gap-3 stacked:*:w-auto stacked:*:min-w-fit stacked:*:first:basis-full">
                  {SORT_HEADERS.map((h) => (
                    <ColHeader
                      key={h.value}
                      label={h.label}
                      sortKey={h.value}
                      current={sortKey}
                      dir={sortDir}
                      onSort={onSort}
                      className={h.className}
                    />
                  ))}
                </div>
              </div>
              <VirtualizedGrid
                items={rows}
                getKey={(f) => f.path}
                mode="list"
                itemHeight={FOLDER_ROW_HEIGHT}
                scrollElement={scrollElement}
                renderItem={(f) => (
                  <FolderCard
                    folder={f}
                    parentTotal={folder.total}
                    shareBy={shareBy}
                    layout="list"
                    index={rows.indexOf(f)}
                    leaving={leaving?.has(f.path)}
                    to={linkTo(f.path)}
                    onDelete={onDelete}
                    onRename={onRename}
                    onMerge={onMerge}
                    redact={redact}
                  />
                )}
              />
            </div>
          )}
        </FoldedFolders>
      )}
    </div>
  );
}
