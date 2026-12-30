import { useState, useMemo } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Film, Wrench, Loader2, SearchX } from "lucide-react";
import { EmptyState } from "@/components/EmptyState";
import { GridSkeleton } from "@/components/Skeletons";
import { ShellBody } from "@/components/browse/ShellBody";
import { VideoFileBrowser } from "@/components/files/VideoFileBrowser";
import { toolboxApi, api } from "@/lib/api";
import type { VideoFile } from "@/types/file";
import { FileListHeader, ColHeader } from "@/components/FileSelectGrid";
import { searchByName, sortByValue } from "@/lib/fileRows";
import { VIDEO_SORTS, type FileSort } from "@/lib/fileSort";
import { videoSortValue } from "@/lib/videoRows";
import { useLiveCatalogue } from "@/hooks/useLiveCatalogue";
import { useBulkJob } from "@/hooks/useBulkJob";
import { useQueryBuilder } from "@/hooks/useQueryBuilder";
import { useScrollParent } from "@/hooks/useScrollParent";
import { useListSelection } from "@/hooks/useSelection";
import { useShellVideoFiles } from "@/hooks/useShellFiles";
import { useShellSort } from "@/hooks/useSort";
import { VideoPlayerModal } from "@/components/VideoPlayerModal";
import { videoFields } from "@/lib/videoFields";
import { useGridSize } from "@/hooks/useGridSize";
import { ToolboxFixChips, type FixKey, type FixValues } from "@/components/toolbox/ToolboxFixChips";
import { KeepOriginalsToggle } from "@/components/KeepOriginalsToggle";
import { SelectionBar } from "@/components/SelectionBar";
import { TapHint } from "@/components/TapHint";
import { BulkJobProgress } from "@/components/compress/BulkJobProgress";
import { sumSizeOf } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { canRetryCpu } from "@/lib/retryCpu";
import { PageTitle } from "@/components/PageTitle";

const FIX_LABELS = {
  done: "Fix complete",
  failed: "Fix failed",
  running: (file: string) => `Fixing: ${file}`,
};

const FIX_DEFAULTS: FixValues = {
  trimStart: 0,
  trimEnd: 0,
  audioChannel: "auto",
  rotateDeg: 90,
  syncOffsetMs: 0,
};

export function Toolbox() {
  const queryClient = useQueryClient();
  const [scroller, pageRef] = useScrollParent();
  const builder = useQueryBuilder(videoFields);
  const { evaluate } = builder;
  const { shell, libraryId, files } = useShellVideoFiles("toolbox");

  const [activeFixes, setActiveFixes] = useState<Set<FixKey>>(() => new Set());
  const [fixValues, setFixValues] = useState<FixValues>(FIX_DEFAULTS);
  const [keepOriginal, setKeepOriginal] = useState(true);

  const addFix = (key: FixKey) => setActiveFixes((s) => new Set(s).add(key));
  const removeFix = (key: FixKey) =>
    setActiveFixes((s) => {
      const next = new Set(s);
      next.delete(key);
      return next;
    });
  const patchFixValues = (patch: Partial<FixValues>) => setFixValues((v) => ({ ...v, ...patch }));

  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [gridSize, setGridSize] = useGridSize(200);
  const sort = useShellSort(VIDEO_SORTS);
  const { sortKey, sortDir } = sort;
  const [playingFile, setPlayingFile] = useState<VideoFile | null>(null);

  const [search, setSearch] = useState("");

  // A file added, removed or changed in the open library: read its rows again.
  useLiveCatalogue("video", libraryId);

  const displayFiles = useMemo(
    () =>
      files
        ? sortByValue(
            files.filter((f) => evaluate(f)),
            (f) => videoSortValue(f, sortKey),
            sortDir,
          )
        : null,
    [files, evaluate, sortKey, sortDir],
  );
  const filteredFiles = useMemo(
    () => (displayFiles ? searchByName(displayFiles, search) : null),
    [displayFiles, search],
  );
  const {
    selected,
    toggle: toggleFile,
    selectAll: selectAllIds,
    selectNone,
    orderedIds,
    selectedFiles,
    marqueeProps,
  } = useListSelection(filteredFiles);

  const bulk = useBulkJob("toolbox_fix", (done) => {
    if (done.status === "completed") {
      void queryClient.invalidateQueries({ queryKey: ["catalogue"] });
    }
  });

  const hasFix = activeFixes.size > 0;

  const handleStart = () => {
    if (selectedFiles.length === 0 || !hasFix) return;
    void bulk.launch(() =>
      toolboxApi.start({
        file_ids: selectedFiles.map((f) => f.id),
        trim_start: activeFixes.has("trim") ? fixValues.trimStart : 0,
        trim_end: activeFixes.has("trim") ? fixValues.trimEnd : 0,
        audio_channel: activeFixes.has("audio") ? fixValues.audioChannel : null,
        rotate_deg: activeFixes.has("rotate") ? fixValues.rotateDeg : null,
        normalize: activeFixes.has("normalize"),
        repair_audio: activeFixes.has("repair"),
        faststart: activeFixes.has("faststart"),
        sync_offset_ms:
          activeFixes.has("sync") && fixValues.syncOffsetMs !== 0 ? fixValues.syncOffsetMs : null,
        keep_original: keepOriginal,
      }),
    );
  };

  const sortHeader = (label: string, key: FileSort, className: string) => (
    <ColHeader
      label={label}
      sortKey={key}
      current={sortKey}
      dir={sortDir}
      onSort={sort.toggleSort}
      className={className}
    />
  );
  const listHeader = (
    <FileListHeader className="py-1.5 border-b border-border/30 bg-muted/20">
      {sortHeader("Filename", "name", "flex-1")}
      {sortHeader("Codec", "codec", "w-14 justify-end shrink-0")}
      {sortHeader("Duration", "duration", "w-14 justify-end shrink-0")}
      {sortHeader("Size", "size", "w-16 justify-end shrink-0")}
    </FileListHeader>
  );

  const body = (
    <ShellBody
      shell={shell}
      scroller={scroller}
      icon={Film}
      layout={{ mode: viewMode, onMode: setViewMode, size: gridSize, onSize: setGridSize }}
      sort={sort.control}
      search={search}
      onSearch={setSearch}
      registry={videoFields}
      builder={builder}
    >
      {!filteredFiles ? (
        <GridSkeleton />
      ) : filteredFiles.length === 0 ? (
        <EmptyState
          icon={files && files.length > 0 ? SearchX : Film}
          title="No files found"
          description={
            files && files.length > 0 ? "No files match your filters." : "No files in this folder."
          }
          size="sm"
        />
      ) : (
        <VideoFileBrowser
          items={filteredFiles}
          viewMode={viewMode}
          cardSize={gridSize}
          scrollElement={scroller}
          selected={selected}
          onToggle={toggleFile}
          onPlay={setPlayingFile}
          marquee={marqueeProps}
          listHeader={listHeader}
        />
      )}
    </ShellBody>
  );

  return (
    <div ref={pageRef} className="p-4 md:p-8 space-y-6">
      {playingFile && (
        <VideoPlayerModal
          catalogue="video"
          file={playingFile}
          streamUrl={api.streamUrl(playingFile.id)}
          subtitleTracksUrl={api.subtitleTracksUrl(playingFile.id)}
          onClose={() => setPlayingFile(null)}
        />
      )}

      <div>
        <PageTitle>Toolbox</PageTitle>
        <p className="text-sm text-muted-foreground mt-1">
          Trim, fix audio, rotate, normalize, and other lossless-where-possible per-file fixes.
          Stack as many as you need — one job, one pass. Originals saved to{" "}
          <code className="font-mono text-xs">_originals/</code> when enabled.
        </p>
      </div>

      <div className="shrink-0 space-y-3">
        <div className="rounded-lg border bg-card px-4 py-3">
          <KeepOriginalsToggle checked={keepOriginal} onChange={setKeepOriginal} />
        </div>
        <div className="rounded-lg border bg-card p-4">
          <ToolboxFixChips
            active={activeFixes}
            values={fixValues}
            onAdd={addFix}
            onRemove={removeFix}
            onChange={patchFixValues}
          />
        </div>
      </div>

      <BulkJobProgress
        job={bulk}
        labels={FIX_LABELS}
        jobId={bulk.jobId}
        canRetry={canRetryCpu(bulk.job)}
        onRetried={bulk.start}
      />

      {body}

      <SelectionBar
        count={selected.size}
        bytes={sumSizeOf(filteredFiles ?? [], selected)}
        onClear={selectNone}
        onSelectAll={() => selectAllIds(orderedIds)}
        selectAllDisabled={selected.size === orderedIds.length}
      >
        <TapHint content={hasFix ? undefined : "Pick at least one fix"}>
          <Button
            size="sm"
            onClick={handleStart}
            disabled={!hasFix || bulk.isRunning || bulk.starting}
            title={!hasFix ? "Pick at least one fix" : undefined}
          >
            {bulk.starting ? (
              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
            ) : (
              <Wrench className="h-4 w-4 mr-2" />
            )}
            Fix
          </Button>
        </TapHint>
      </SelectionBar>
    </div>
  );
}
