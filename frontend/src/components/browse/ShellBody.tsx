import type { CardKind } from "@/lib/fileCard";
import { useMemo, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import type { ViewMode } from "@/components/DataToolbar";
import { EmptyState } from "@/components/EmptyState";
import { QueryError } from "@/components/QueryError";
import { GridSkeleton } from "@/components/Skeletons";
import { FilterRow } from "@/components/browse/FilterRow";
import { LibraryBrowse } from "@/components/browse/LibraryBrowse";
import { LibraryCards } from "@/components/browse/LibraryCards";
import { MergeFolderDialog } from "@/components/browse/MergeFolderDialog";
import { RenameDialog } from "@/components/organize/RenameDialog";
import type { useFolderOps } from "@/hooks/useFolderOps";
import type { SortDir } from "@/components/FileSelectGrid";
import { useBrowsePlace } from "@/hooks/useBrowsePlace";
import type { FieldDef, useQueryBuilder } from "@/hooks/useQueryBuilder";
import type { useShellFiles } from "@/hooks/useShellFiles";
import { folderCovers } from "@/lib/folderCovers";

type Shell = ReturnType<typeof useShellFiles>;

const DEFAULT_CARD_SIZE = 180;

/**
 * Everything a page on the library shell draws around its files: the loading, error and empty
 * states, the library cards, and for an open library the scope pill, breadcrumb, folder cards and
 * the filter row. `children` is the page's own file grid or list, shown once the rows
 * are in. `error` is a page's own extra read that failed (Compress's heavy values).
 */
export function ShellBody<T, S extends string>({
  shell,
  scroller,
  icon,
  layout,
  cardKind,
  sort,
  search,
  onSearch,
  registry,
  builder,
  error,
  folderActions,
  actions,
  children,
}: {
  shell: Pick<
    Shell,
    "foldersQ" | "folders" | "cards" | "current" | "browse" | "view" | "folderSort"
  > & {
    librariesError?: { error: unknown; retry: () => void } | null;
    favoritesError?: { error: unknown; retry: () => void } | null;
  };
  scroller: HTMLElement | null;
  /** The empty state's icon (the media type's). */
  icon: LucideIcon;
  /** Layout and sort go to the sheet's View part. Folder cards follow the layout (grid when none). */
  layout?: {
    mode: ViewMode;
    onMode: (v: ViewMode) => void;
    size: number;
    onSize: (v: number) => void;
  };
  /** What the cards show, for the shape of their pictures; left out on a page with none. */
  cardKind?: CardKind;
  sort?: {
    options: { value: S; label: string }[];
    key: S;
    onKey: (key: S) => void;
    dir: SortDir;
    onDir: () => void;
  };
  search: string;
  onSearch: (v: string) => void;
  registry: FieldDef<T>[];
  builder: Pick<
    ReturnType<typeof useQueryBuilder<T>>,
    "clauses" | "fieldsByKey" | "addClause" | "removeClause" | "updateClause"
  >;
  error?: { error: unknown; retry: () => void } | null;
  /** Rename and merge buttons on the folder cards, with their dialogs (the Files pages). */
  folderActions?: ReturnType<typeof useFolderOps>;
  /** The page's `ActionRow`, beside the filters. */
  actions?: ReactNode;
  children: ReactNode;
}) {
  const { foldersQ, folders, cards, current, browse, view, folderSort } = shell;
  const catalogue = browse.catalogue;

  useBrowsePlace(shell, scroller, onSearch);
  const covers = useMemo(
    () => (catalogue.data ? folderCovers(catalogue.data, browse.folder) : undefined),
    [catalogue.data, browse.folder],
  );

  if (foldersQ.isLoading) return <GridSkeleton />;
  if (foldersQ.error) {
    return <QueryError error={foldersQ.error} onRetry={() => void foldersQ.refetch()} />;
  }
  if (!folders || folders.length === 0) {
    return (
      <EmptyState
        icon={icon}
        title="No folders yet"
        description="Add a folder in Settings, or tick this type on one you already added."
        action={
          <Button asChild>
            <Link to="/settings?tab=libraries">Add a folder</Link>
          </Button>
        }
      />
    );
  }
  if (browse.library === null) {
    return <LibraryCards libraries={cards} linkTo={(id) => ({ search: `?lib=${id}` })} />;
  }
  if (catalogue.error) {
    return <QueryError error={catalogue.error} onRetry={() => void catalogue.refetch()} />;
  }
  const failed = shell.librariesError ?? shell.favoritesError ?? error;
  if (failed) return <QueryError error={failed.error} onRetry={failed.retry} />;

  const linkTo = (path: string | null) => {
    const next = new URLSearchParams();
    if (path !== null && browse.library !== null) next.set("lib", String(browse.library));
    if (path) next.set("path", path);
    return { search: next.toString() ? `?${next}` : "" };
  };

  return (
    <LibraryBrowse
      libraryName={current?.name ?? ""}
      hasLibraryList={folders.length > 1}
      folder={browse.folder}
      scope={browse.scope}
      onScope={browse.setScope}
      view={view}
      linkTo={linkTo}
      viewMode={layout?.mode ?? "grid"}
      cardSize={layout?.size ?? DEFAULT_CARD_SIZE}
      scrollElement={scroller}
      sortKey={folderSort.sortKey}
      sortDir={folderSort.sortDir}
      onSort={folderSort.toggleSort}
      search={search}
      covers={covers}
      filters={
        <FilterRow
          layout={layout}
          cardKind={cardKind}
          folderSort={folderSort.control}
          sort={sort}
          search={search}
          onSearch={onSearch}
          registry={registry}
          builder={builder}
        />
      }
      actions={actions}
      onRename={folderActions?.onRename}
      onMerge={folderActions?.onMerge}
    >
      {children}
      {folderActions && (
        <>
          <RenameDialog {...folderActions.renameProps} />
          <MergeFolderDialog {...folderActions.mergeProps} />
        </>
      )}
    </LibraryBrowse>
  );
}
