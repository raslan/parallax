import { useState, useEffect, useMemo } from "react";
import { Scissors, Loader2, Trash2, LayoutGrid, List } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { ListSkeleton } from "@/components/Skeletons";
import { EmptyState } from "@/components/EmptyState";
import {
  FileGridCard,
  FileListHeader,
  FileListRow,
  FileRowName,
} from "@/components/FileSelectGrid";
import { RelativeTime } from "@/components/RelativeTime";
import { SelectionBar } from "@/components/SelectionBar";
import { QueryError } from "@/components/QueryError";
import { api, qk } from "@/lib/api";
import { getErrorMessage } from "@/lib/api/client";
import type { VideoFile } from "@/types/file";
import { VideoPlayerModal } from "@/components/VideoPlayerModal";
import { VideoThumbnail } from "@/components/VideoThumbnail";
import { PageGrid } from "@/components/PageGrid";
import { GridSizeControl } from "@/components/GridSizeControl";
import { useGridSize } from "@/hooks/useGridSize";
import {
  formatSize,
  formatDuration,
  formatUnixDate,
  describeSelection,
  sumSizeOf,
} from "@/lib/format";
import { QueryBuilder } from "@/components/QueryBuilder";
import { LibraryBar } from "@/components/LibraryBar";
import { MatchToolbar } from "@/components/MatchToolbar";
import { useStackedList } from "@/hooks/useStackedList";
import { useQueryBuilder } from "@/hooks/useQueryBuilder";
import { cleanupFields } from "@/lib/cleanupFields";
import { useLiveFiles } from "@/hooks/useLiveFiles";
import { useSelection, useSelectionOrder } from "@/hooks/useSelection";
import { useSort } from "@/hooks/useSort";
import { useConfirm } from "@/hooks/useConfirm";
import { PageTitle } from "@/components/PageTitle";

/**
 * Secondary columns drop away on a narrow desktop window so the name stays readable. A stacked
 * row puts them all under the name, where there is room.
 */
function CleanupColumns({ file }: { file: VideoFile }) {
  return (
    <>
      <span className="hidden md:block stacked:block text-xs text-muted-foreground font-mono w-20 text-right shrink-0">
        {file.file_width && file.file_height ? `${file.file_width}×${file.file_height}` : "—"}
      </span>
      {/* Stacked, no header stands over a bare number or date to say which one it is. */}
      <span className="hidden lg:block stacked:block text-xs text-muted-foreground font-mono w-14 text-right shrink-0 stacked:after:content-['_fps']">
        {file.file_fps != null ? file.file_fps.toFixed(2) : "—"}
      </span>
      <span className="text-xs text-muted-foreground font-mono w-16 text-right shrink-0">
        {formatDuration(file.duration)}
      </span>
      <span className="hidden lg:block stacked:block text-xs text-muted-foreground font-mono w-24 text-right shrink-0 stacked:before:content-['content:_']">
        {formatUnixDate(file.file_date)}
      </span>
      <span className="hidden lg:block stacked:block text-xs text-muted-foreground font-mono w-24 text-right shrink-0 stacked:before:content-['modified:_']">
        <RelativeTime unix={file.file_mtime} fallback="—" inControl />
      </span>
      <span className="text-xs text-muted-foreground font-mono w-16 text-right shrink-0">
        {formatSize(file.size)}
      </span>
    </>
  );
}

export function Cleanup() {
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const queryClient = useQueryClient();
  const confirm = useConfirm();

  const { clauses, fieldsByKey, addClause, removeClause, updateClause, evaluate } =
    useQueryBuilder(cleanupFields);

  const {
    selected,
    setSelected,
    toggle: toggleOne,
    selectAll: selectAllIds,
    setOrder,
    marqueeProps,
  } = useSelection();
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [playingFile, setPlayingFile] = useState<VideoFile | null>(null);
  const [viewMode, setViewMode] = useState<"list" | "grid">("list");
  // A stacked row takes its name, path and up to three lines of values, so its slot is taller.
  const [stacked, listRef] = useStackedList();
  const [gridSize, setGridSize] = useGridSize(180);
  const {
    sortKey: sortBy,
    setSortKey: setSortBy,
    sortDir,
    setSortDir,
  } = useSort<string>("filename");

  const { data: libraries = [] } = useQuery({
    queryKey: qk.libraries(),
    queryFn: () => api.getLibraries(),
  });

  // Default to the first library once they load.
  useEffect(() => {
    if (selectedId == null && libraries.length > 0) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSelectedId(libraries[0]!.id);
    }
  }, [libraries, selectedId]);

  const {
    data: allFilesData,
    isLoading: loading,
    error: fetchError,
    refetch: refetchFiles,
  } = useQuery({
    queryKey: qk.cleanupFiles(selectedId ?? -1),
    queryFn: () => api.getCleanupFiles(selectedId as number),
    enabled: selectedId != null,
  });
  const allFiles = selectedId == null ? null : (allFilesData ?? null);
  const displayError = error ?? (fetchError ? getErrorMessage(fetchError) : null);

  useLiveFiles("video", selectedId, () => {
    if (selectedId != null) {
      queryClient.invalidateQueries({ queryKey: qk.cleanupFiles(selectedId) });
    }
  });

  const SORT_OPTIONS = [
    { value: "filename", label: "Name" },
    { value: "size", label: "Size" },
    { value: "duration", label: "Duration" },
    { value: "video_bitrate", label: "Bitrate" },
    { value: "file_date", label: "Content date" },
    { value: "created_at", label: "Added to library" },
    { value: "file_mtime", label: "Date modified" },
  ] as const;

  const filteredResults = useMemo(() => {
    if (!allFiles) return null;
    return allFiles.filter((f) => evaluate(f));
  }, [allFiles, evaluate]);

  const sortedResults = useMemo(() => {
    if (!filteredResults) return null;
    const dir = sortDir === "asc" ? 1 : -1;
    return [...filteredResults].sort((a, b) => {
      const av = (a[sortBy as keyof VideoFile] ?? "") as unknown;
      const bv = (b[sortBy as keyof VideoFile] ?? "") as unknown;
      if (typeof av === "number" && typeof bv === "number") return (av - bv) * dir;
      return String(av).localeCompare(String(bv)) * dir;
    });
  }, [filteredResults, sortBy, sortDir]);
  const orderedIds = useMemo(() => (sortedResults ?? []).map((f) => f.id), [sortedResults]);
  useSelectionOrder(setOrder, orderedIds);

  const toggleAll = () => {
    if (!sortedResults) return;
    if (selected.size === sortedResults.length) {
      setSelected(new Set());
    } else {
      selectAllIds(sortedResults.map((f) => f.id));
    }
  };

  const handleDelete = async () => {
    if (!selectedId || selected.size === 0 || !allFiles) return;
    if (
      !(await confirm({
        title: "Move to originals?",
        description: `Move ${describeSelection(selected.size, "file", sumSizeOf(allFiles, selected))} to _originals/ and remove from library?`,
        confirmText: "Move",
        destructive: true,
      }))
    )
      return;
    setDeleting(true);
    setError(null);
    try {
      await api.deleteCleanupFiles(selectedId, [...selected]);
      queryClient.setQueryData<VideoFile[]>(qk.cleanupFiles(selectedId), (prev) =>
        prev ? prev.filter((f) => !selected.has(f.id)) : prev,
      );
      setSelected(new Set());
    } catch (e: unknown) {
      setError(getErrorMessage(e, "Delete failed"));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="p-4 md:p-8 space-y-6 md:h-full flex flex-col">
      <div className="flex items-start justify-between gap-4 shrink-0">
        <div>
          <PageTitle>Cleanup</PageTitle>
          <p className="text-sm text-muted-foreground mt-1">
            Stack filters to find files matching all conditions, then bulk-delete matches.
          </p>
        </div>
      </div>

      {libraries.length > 0 && (
        <LibraryBar
          libraries={libraries}
          libraryId={selectedId}
          onLibraryChange={(id) => {
            setSelectedId(id);
            setSelected(new Set());
            setError(null);
          }}
        />
      )}

      <div className="rounded-lg border bg-card p-4 shrink-0">
        <QueryBuilder
          registry={cleanupFields}
          clauses={clauses}
          fieldsByKey={fieldsByKey}
          onAdd={addClause}
          onRemove={removeClause}
          onUpdate={updateClause}
        />
      </div>

      {fetchError ? (
        <QueryError error={fetchError} onRetry={() => void refetchFiles()} />
      ) : (
        error && <p className="text-sm text-destructive">{error}</p>
      )}

      {loading && <ListSkeleton />}

      {!loading && allFiles === null && !displayError && (
        <EmptyState
          icon={Scissors}
          title="Ready to search"
          description="Add a filter above to narrow these files down. All active filters stack — results must match every condition."
        />
      )}

      {!loading && sortedResults !== null && sortedResults.length === 0 && (
        <EmptyState
          icon={Scissors}
          title="No files match"
          description="Try adjusting the filters."
        />
      )}

      {!loading && sortedResults !== null && sortedResults.length > 0 && (
        <div className="flex-1 min-h-0 flex flex-col gap-3">
          <MatchToolbar
            count={sortedResults.length}
            allSelected={selected.size === sortedResults.length && sortedResults.length > 0}
            onToggleAll={toggleAll}
            sortBy={sortBy}
            onSortByChange={setSortBy}
            sortOptions={SORT_OPTIONS}
            sortDir={sortDir}
            onToggleSortDir={() => setSortDir((d) => (d === "asc" ? "desc" : "asc"))}
          >
            {/* One unit, so the card size never wraps away from the switch it belongs to. */}
            <div className="ml-auto flex items-center gap-3 max-sm:grow max-sm:justify-between">
              <div className="flex items-center rounded-md border border-input overflow-hidden">
                <button
                  onClick={() => setViewMode("list")}
                  className={`h-8 w-8 flex items-center justify-center transition-colors pointer-coarse:h-11 pointer-coarse:w-11 ${viewMode === "list" ? "bg-accent text-foreground" : "text-muted-foreground hover:text-foreground hover:bg-accent/50"}`}
                  title="List view"
                  data-testid="view-list"
                >
                  <List className="h-3.5 w-3.5" />
                </button>
                <button
                  onClick={() => setViewMode("grid")}
                  className={`h-8 w-8 flex items-center justify-center transition-colors pointer-coarse:h-11 pointer-coarse:w-11 ${viewMode === "grid" ? "bg-accent text-foreground" : "text-muted-foreground hover:text-foreground hover:bg-accent/50"}`}
                  title="Grid view"
                  data-testid="view-grid"
                >
                  <LayoutGrid className="h-3.5 w-3.5" />
                </button>
              </div>
              {viewMode === "grid" && <GridSizeControl value={gridSize} onChange={setGridSize} />}
            </div>
          </MatchToolbar>
          <SelectionBar
            count={selected.size}
            bytes={sumSizeOf(allFiles ?? [], selected)}
            onClear={() => setSelected(new Set())}
          >
            <Button variant="destructive" size="sm" disabled={deleting} onClick={handleDelete}>
              {deleting ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 mr-2 animate-spin" />
                  Deleting…
                </>
              ) : (
                <>
                  <Trash2 className="h-3.5 w-3.5 mr-2" />
                  Delete
                </>
              )}
            </Button>
          </SelectionBar>

          {viewMode === "list" ? (
            <div className="flex-1 min-h-0 flex flex-col rounded-lg border border-border overflow-hidden">
              <FileListHeader className="min-h-12 px-3 py-2 bg-muted/40 text-xs text-muted-foreground uppercase tracking-wider">
                <span className="flex-1 min-w-0">Filename</span>
                <span className="hidden md:block stacked:block w-20 text-right shrink-0">
                  Resolution
                </span>
                <span className="hidden lg:block stacked:block w-14 text-right shrink-0">FPS</span>
                <span className="w-16 text-right shrink-0">Duration</span>
                <span className="hidden lg:block stacked:block w-24 text-right shrink-0">
                  Content date
                </span>
                <span className="hidden lg:block stacked:block w-24 text-right shrink-0">
                  Date modified
                </span>
                <span className="w-16 text-right shrink-0">Size</span>
              </FileListHeader>
              <div ref={listRef} className="flex-1 min-h-0">
                <PageGrid
                  {...marqueeProps}
                  items={sortedResults}
                  getKey={(f) => f.id}
                  mode="list"
                  itemHeight={stacked ? 80 : 52}
                  resetKey={`${selectedId}-${sortBy}-${sortDir}`}
                  renderItem={(f) => (
                    <FileListRow
                      file={f}
                      selected={selected.has(f.id)}
                      onToggle={() => toggleOne(f.id)}
                      onPlay={() => setPlayingFile(f)}
                      thumbnail={
                        <VideoThumbnail
                          fileId={f.id}
                          scannedAt={f.scanned_at}
                          alt={f.filename}
                          imgClassName="h-8 w-14 object-cover rounded"
                          iconClassName="h-3.5 w-3.5 text-muted-foreground/40"
                          fallbackClassName="h-8 w-14 bg-muted rounded"
                        />
                      }
                      name={<FileRowName filename={f.filename} path={f.path} />}
                      columns={<CleanupColumns file={f} />}
                      className="pl-3 pr-3 hover:bg-muted/20 stacked:h-20"
                    />
                  )}
                />
              </div>
            </div>
          ) : (
            <div className="flex-1 min-h-0">
              <PageGrid
                {...marqueeProps}
                items={sortedResults}
                getKey={(f) => f.id}
                mode="grid"
                itemHeight={200}
                itemAspectRatio={4 / 3}
                itemChromeHeight={58}
                minColumnWidth={gridSize}
                resetKey={`${selectedId}-${sortBy}-${sortDir}-${gridSize}`}
                renderItem={(f) => (
                  <FileGridCard
                    file={f}
                    selected={selected.has(f.id)}
                    onToggle={() => toggleOne(f.id)}
                    onPlay={() => setPlayingFile(f)}
                  />
                )}
              />
            </div>
          )}
        </div>
      )}

      {playingFile && (
        <VideoPlayerModal
          file={playingFile}
          streamUrl={api.streamUrl(playingFile.id)}
          subtitleTracksUrl={api.subtitleTracksUrl(playingFile.id)}
          onClose={() => setPlayingFile(null)}
        />
      )}
    </div>
  );
}
