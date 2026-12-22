import type { ViewMode } from "@/components/DataToolbar";
import { QueryError } from "@/components/QueryError";
import { StatPanel } from "@/components/StatPanel";
import { BrowseControls } from "@/components/organize/BrowseControls";
import { FileBrowser } from "@/components/organize/FileBrowser";
import { FolderBrowser } from "@/components/organize/FolderBrowser";
import { OrganizeFilterCard } from "@/components/organize/OrganizeFilterCard";
import type { useMultiTrackFiles } from "@/hooks/useMultiTrackFiles";
import type { useOrganizeBrowse } from "@/hooks/useOrganizeBrowse";
import type { useSort } from "@/hooks/useSort";
import { audioControlsSource } from "@/lib/browseSource";
import { invertSelection } from "@/lib/organizeSelect";
import {
  FILE_SORT_OPTIONS,
  FOLDER_SORT_OPTIONS,
  type FileSortKey,
  type FolderSortKey,
} from "@/lib/organizeSort";

// No tag sorts: see `useMultiTrackFiles`.
const FILE_SORTS = FILE_SORT_OPTIONS.filter((o) => !o.value.startsWith("tag_"));

const EMPTY = {
  title: "No multi-track videos here",
  description: "Only videos with two or more audio tracks are listed.",
};

function hiddenNote(count: number) {
  if (count === 0) return undefined;
  return count === 1
    ? "1 video with a single audio track is hidden"
    : `${count.toLocaleString()} videos with a single audio track are hidden`;
}

/**
 * Audio Controls below its root bar, once the scan is done: the counts, Organize's controls
 * and folders, then the filters and the multi-track videos.
 */
export function AudioControlsBrowser({
  browse,
  list,
  folderSort,
  fileSort,
  viewMode,
  onViewMode,
  cardSize,
  onCardSize,
  scroller,
}: {
  browse: ReturnType<typeof useOrganizeBrowse>;
  list: ReturnType<typeof useMultiTrackFiles>;
  folderSort: ReturnType<typeof useSort<FolderSortKey>>;
  fileSort: ReturnType<typeof useSort<FileSortKey>>;
  viewMode: ViewMode;
  onViewMode: (v: ViewMode) => void;
  cardSize: number;
  onCardSize: (v: number) => void;
  scroller: HTMLElement | null;
}) {
  const { folderQ, filesQ, hasFiles, detailsProgress, linkTo } = browse;
  const { multi, single, registry, filters, selection } = list;
  const folder = folderQ.data;
  const videos = filesQ.data?.length ?? folder?.direct.videos;
  // Until a multi-track video turns up, an unfinished probe is not "none".
  const probing = multi.length === 0 && !detailsProgress.done;

  return (
    <div className="animate-slide-up-fade space-y-4">
      <StatPanel
        stats={[
          { label: "Videos here", value: videos?.toLocaleString() ?? "—" },
          {
            label: "Multi-track",
            value: folder ? multi.length.toLocaleString() : "—",
            accent: true,
          },
          { label: "Folders", value: folder?.subfolders.length.toLocaleString() ?? "—" },
        ]}
      />
      <BrowseControls
        viewMode={viewMode}
        onViewMode={onViewMode}
        size={cardSize}
        onSize={onCardSize}
        folderSort={
          folder && folder.subfolders.length > 0
            ? {
                label: "Sort folders",
                options: FOLDER_SORT_OPTIONS,
                value: folderSort.sortKey,
                dir: folderSort.sortDir,
                onSort: folderSort.toggleSort,
              }
            : undefined
        }
        fileSort={
          multi.length > 0
            ? {
                label: "Sort files",
                options: FILE_SORTS,
                value: fileSort.sortKey,
                dir: fileSort.sortDir,
                onSort: fileSort.toggleSort,
              }
            : undefined
        }
      />
      <FolderBrowser
        folder={folder}
        viewMode={viewMode}
        cardSize={cardSize}
        scrollElement={scroller}
        sortKey={folderSort.sortKey}
        sortDir={folderSort.sortDir}
        onSort={folderSort.toggleSort}
        linkTo={linkTo}
        emptyDescription={`${folder?.name} has no files or subfolders (hidden entries are skipped).`}
      />
      {hasFiles &&
        (filesQ.isError ? (
          <QueryError error={filesQ.error} onRetry={() => void filesQ.refetch()} />
        ) : (
          <>
            {multi.length > 0 && (
              <OrganizeFilterCard
                registry={registry}
                clauses={filters.clauses}
                fieldsByKey={filters.fieldsByKey}
                onAdd={filters.addClause}
                onRemove={filters.removeClause}
                onUpdate={filters.updateClause}
                stillLoading={filters.stillLoading}
                redact={false}
                fileNames={filters.fileNames}
                onPickName={filters.pickName}
                smartOptions={selection.smartOptions}
                visibleCount={filters.visiblePaths.length}
                hasSelection={selection.selected.size > 0}
                onInvert={() =>
                  selection.selectAll(invertSelection(filters.visiblePaths, selection.selected))
                }
                onClear={selection.selectNone}
              />
            )}
            <FileBrowser
              source={audioControlsSource}
              tracks
              note={hiddenNote(single)}
              empty={EMPTY}
              files={!filesQ.data || probing ? undefined : filters.sortedFiles}
              sortKey={fileSort.sortKey}
              sortDir={fileSort.sortDir}
              onSort={fileSort.toggleSort}
              details={detailsProgress.details}
              progress={detailsProgress}
              selected={selection.selected}
              onToggleSelect={(f) => selection.toggle(f.path)}
              filtered={filters.clauses.length > 0}
              viewMode={viewMode}
              cardSize={cardSize}
              scrollElement={scroller}
              marquee={selection.marqueeProps}
            />
          </>
        ))}
    </div>
  );
}
