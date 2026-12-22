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

type Hidden = ReturnType<typeof useMultiTrackFiles>["hidden"];

// No tag sorts: see `useMultiTrackFiles`.
const FILE_SORTS = FILE_SORT_OPTIONS.filter((o) => !o.value.startsWith("tag_"));

const EMPTY = {
  title: "No multi-track videos here",
  description: "Only videos with two or more audio tracks are listed.",
};

const EMPTY_UNREAD = {
  title: "Some videos could not be read",
  description: "None of the videos that could be read here has two or more audio tracks.",
};

const emptyFor = ({ unreadable }: Hidden) => (unreadable > 0 ? EMPTY_UNREAD : EMPTY);

function hiddenNote({ single, trackless, unreadable }: Hidden) {
  const videos = (n: number) => (n === 1 ? "1 video" : `${n.toLocaleString()} videos`);
  const are = (n: number) => (n === 1 ? "is" : "are");
  const few = single + trackless;
  const why = trackless > 0 ? "fewer than two audio tracks" : "a single audio track";
  const parts = [
    few > 0 && `${videos(few)} with ${why} ${are(few)} hidden`,
    unreadable > 0 && `${videos(unreadable)} could not be read and ${are(unreadable)} hidden`,
  ];
  return parts.filter(Boolean).join(" · ") || undefined;
}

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
  const { multi, hidden, showFilters, filtered, registry, filters, selection } = list;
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
            {showFilters && (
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
              note={hiddenNote(hidden)}
              empty={emptyFor(hidden)}
              files={!filesQ.data || probing ? undefined : filters.sortedFiles}
              sortKey={fileSort.sortKey}
              sortDir={fileSort.sortDir}
              onSort={fileSort.toggleSort}
              details={detailsProgress.details}
              progress={detailsProgress}
              selected={selection.selected}
              onToggleSelect={(f) => selection.toggle(f.path)}
              filtered={filtered}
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
