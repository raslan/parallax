import { useMemo, type ReactNode } from "react";
import type { To } from "react-router";
import type { ViewMode } from "@/components/DataToolbar";
import type { SortDir } from "@/components/FileSelectGrid";
import { ScopePill } from "@/components/browse/ScopePill";
import { FolderBrowser } from "@/components/organize/FolderBrowser";
import { cleanFolder, type FolderView, type Scope } from "@/lib/libraryScope";
import type { FolderSortKey } from "@/lib/organizeSort";
import type { FolderNodeInfo, OrganizeFolder } from "@/types/organize";

/** The breadcrumb path that stands for the list of libraries (no real folder path starts with NUL). */
const LIBRARIES = "\0libraries";

/**
 * The shell around one open library folder: the scope pill, the breadcrumb, the folder cards, and
 * then `children` (the page's own file grid or list, so each page keeps its selection and actions).
 * `view` undefined means the catalogue is loading. With several libraries the breadcrumb starts at
 * "Libraries"; `linkTo(null)` is that list, `linkTo("")` the library root. The All scope has no
 * folders, so its breadcrumb stops at the library. Props-in, callbacks-out.
 */
export function LibraryBrowse({
  libraryName,
  hasLibraryList,
  folder,
  scope,
  onScope,
  view,
  linkTo,
  viewMode,
  cardSize,
  scrollElement,
  sortKey,
  sortDir,
  onSort,
  search,
  actions,
  onRename,
  onMerge,
  children,
}: {
  libraryName: string;
  /** More than one library holds this kind, so the breadcrumb can go back up to the list. */
  hasLibraryList: boolean;
  folder: string;
  scope: Scope;
  onScope: (s: Scope) => void;
  view: FolderView | undefined;
  linkTo: (path: string | null) => To;
  viewMode: ViewMode;
  cardSize: number;
  scrollElement: HTMLElement | null;
  sortKey: FolderSortKey;
  sortDir: SortDir;
  onSort: (key: FolderSortKey) => void;
  /** The page's name box: it narrows the folder cards too. */
  search?: string;
  /** The page's controls at the right of the scope pill (its View & Filter button). */
  actions?: ReactNode;
  /** The folder cards' own buttons (the Files pages). */
  onRename?: (folder: FolderNodeInfo) => void;
  onMerge?: (folder: FolderNodeInfo) => void;
  children?: ReactNode;
}) {
  const open = useMemo<OrganizeFolder | undefined>(() => {
    if (!view) return undefined;
    const segments = scope === "all" ? [] : cleanFolder(folder).split("/").filter(Boolean);
    const breadcrumbs = [
      ...(hasLibraryList ? [{ name: "Libraries", path: LIBRARIES }] : []),
      { name: libraryName, path: "" },
      ...segments.map((name, i) => ({ name, path: segments.slice(0, i + 1).join("/") })),
    ];
    return {
      path: segments.join("/"),
      name: segments[segments.length - 1] ?? libraryName,
      parent: null,
      breadcrumbs,
      direct: view.direct,
      total: view.total,
      subfolders: view.folders,
    };
  }, [view, scope, folder, hasLibraryList, libraryName]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <ScopePill value={scope} onChange={onScope} />
        <div className="ml-auto">{actions}</div>
      </div>
      <FolderBrowser
        folder={open}
        viewMode={viewMode}
        cardSize={cardSize}
        scrollElement={scrollElement}
        sortKey={sortKey}
        sortDir={sortDir}
        onSort={onSort}
        search={search}
        linkTo={(path) => linkTo(path === LIBRARIES ? null : path)}
        emptyDescription="Nothing in this folder yet."
        onRename={onRename}
        onMerge={onMerge}
      />
      {children}
    </div>
  );
}
