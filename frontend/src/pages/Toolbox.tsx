import { useState, useEffect, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Film, Wrench, Loader2, SearchX } from "lucide-react";
import { EmptyState } from "@/components/EmptyState";
import { GridSkeleton } from "@/components/Skeletons";
import { ShellBody } from "@/components/browse/ShellBody";
import { VideoFileBrowser } from "@/components/files/VideoFileBrowser";
import { toolboxApi, api, qk } from "@/lib/api";
import { getErrorMessage } from "@/lib/api/client";
import type { VideoFile } from "@/types/file";
import type { SortDir } from "@/components/FileSelectGrid";
import { FileListHeader, ColHeader } from "@/components/FileSelectGrid";
import { applySortDir, filterByFilename } from "@/lib/fileGrid";
import { useLiveCatalogue } from "@/hooks/useLiveCatalogue";
import { useJobPoll } from "@/hooks/useJobPoll";
import { useQueryBuilder } from "@/hooks/useQueryBuilder";
import { useScrollParent } from "@/hooks/useScrollParent";
import { useDropHiddenPicks, useSelection, useSelectionOrder } from "@/hooks/useSelection";
import { useShellVideoFiles } from "@/hooks/useShellFiles";
import { useSort } from "@/hooks/useSort";
import { VideoPlayerModal } from "@/components/VideoPlayerModal";
import { videoFields } from "@/lib/videoFields";
import { useGridSize } from "@/hooks/useGridSize";
import { ToolboxFixChips, type FixKey, type FixValues } from "@/components/toolbox/ToolboxFixChips";
import { KeepOriginalsToggle } from "@/components/LibraryBar";
import { SelectionBar } from "@/components/SelectionBar";
import { TapHint } from "@/components/TapHint";
import { CompressProgress } from "@/components/compress/CompressProgress";
import { sumSizeOf } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { canRetryCpu } from "@/lib/retryCpu";
import { PageTitle } from "@/components/PageTitle";

type SortKey = "filename" | "codec" | "duration" | "size";

const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: "filename", label: "Name" },
  { value: "codec", label: "Codec" },
  { value: "duration", label: "Duration" },
  { value: "size", label: "Size" },
];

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

function sortFiles(files: VideoFile[], key: SortKey, dir: SortDir): VideoFile[] {
  const sorted = [...files].sort((a, b) => {
    let va: number | string, vb: number | string;
    switch (key) {
      case "filename":
        va = a.filename.toLowerCase();
        vb = b.filename.toLowerCase();
        break;
      case "codec":
        va = a.codec_name ?? "";
        vb = b.codec_name ?? "";
        break;
      case "duration":
        va = a.duration ?? 0;
        vb = b.duration ?? 0;
        break;
      case "size":
        va = a.size;
        vb = b.size;
        break;
    }
    return va < vb ? -1 : va > vb ? 1 : 0;
  });
  return applySortDir(sorted, dir);
}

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

  const {
    selected,
    setSelected,
    toggle: toggleFile,
    selectAll: selectAllIds,
    selectNone,
    setOrder,
    marqueeProps,
  } = useSelection();
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [gridSize, setGridSize] = useGridSize(200);
  const {
    sortKey,
    setSortKey,
    sortDir,
    setSortDir,
    toggleSort: handleSort,
  } = useSort<SortKey>("filename");
  const [playingFile, setPlayingFile] = useState<VideoFile | null>(null);

  const [search, setSearch] = useState("");
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);

  // A file added, removed or changed in the open library: read its rows again.
  useLiveCatalogue("video", libraryId);

  const displayFiles = useMemo(
    () =>
      files
        ? sortFiles(
            files.filter((f) => evaluate(f)),
            sortKey,
            sortDir,
          )
        : null,
    [files, evaluate, sortKey, sortDir],
  );
  const filteredFiles = useMemo(
    () => (displayFiles ? filterByFilename(displayFiles, search) : null),
    [displayFiles, search],
  );
  const orderedIds = useMemo(() => (filteredFiles ?? []).map((f) => f.id), [filteredFiles]);
  useSelectionOrder(setOrder, orderedIds);
  useDropHiddenPicks(setSelected, orderedIds);

  const selectedFiles = useMemo(
    () => (filteredFiles ?? []).filter((f) => selected.has(f.id)),
    [filteredFiles, selected],
  );

  const {
    jobId,
    job,
    status: jobStatus,
    progress: jobProgress,
    currentFile: jobCurrentFile,
    error: jobError,
    start: startJobPoll,
    resume: resumeJobPoll,
  } = useJobPoll({
    onTerminal: (job) => {
      if (job.status === "completed") {
        void queryClient.invalidateQueries({ queryKey: ["catalogue"] });
      }
    },
  });

  const { data: allJobs } = useQuery({
    queryKey: qk.jobs(),
    queryFn: () => api.getJobs(100),
    refetchOnMount: "always",
  });
  useEffect(() => {
    if (allJobs) resumeJobPoll(allJobs, (j) => j.type === "toolbox_fix");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allJobs]);

  const hasFix = activeFixes.size > 0;

  const handleStart = async () => {
    if (selectedFiles.length === 0 || !hasFix || starting) return;
    setStarting(true);
    setStartError(null);
    try {
      const { job_id } = await toolboxApi.start({
        file_ids: selectedFiles.map((f) => f.id),
        trim_start: activeFixes.has("trim") ? fixValues.trimStart : 0,
        trim_end: activeFixes.has("trim") ? fixValues.trimEnd : 0,
        audio_channel: activeFixes.has("audio") ? fixValues.audioChannel : null,
        rotate_deg: activeFixes.has("rotate") ? fixValues.rotateDeg : null,
        normalize: activeFixes.has("normalize"),
        faststart: activeFixes.has("faststart"),
        sync_offset_ms:
          activeFixes.has("sync") && fixValues.syncOffsetMs !== 0 ? fixValues.syncOffsetMs : null,
        keep_original: keepOriginal,
      });
      startJobPoll(job_id);
    } catch (e: unknown) {
      setStartError(getErrorMessage(e));
    } finally {
      setStarting(false);
    }
  };

  const handleCancel = async () => {
    if (jobId == null) return;
    try {
      await api.cancelJob(jobId);
    } catch {
      // Ignore error when canceling job
    }
  };

  const sortHeader = (label: string, key: SortKey, className: string) => (
    <ColHeader
      label={label}
      sortKey={key}
      current={sortKey}
      dir={sortDir}
      onSort={handleSort}
      className={className}
    />
  );
  const listHeader = (
    <FileListHeader className="py-1.5 border-b border-border/30 bg-muted/20">
      {sortHeader("Filename", "filename", "flex-1")}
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
      sort={{
        options: SORT_OPTIONS,
        key: sortKey,
        onKey: setSortKey,
        dir: sortDir,
        onDir: () => setSortDir((d) => (d === "asc" ? "desc" : "asc")),
      }}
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

  const isRunning = jobStatus === "running" || jobStatus === "pending";
  const isDone = jobStatus === "completed" || jobStatus === "failed" || jobStatus === "cancelled";

  return (
    <div ref={pageRef} className="p-4 md:p-8 space-y-6">
      {playingFile && (
        <VideoPlayerModal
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

      {(isRunning || isDone) && jobId != null && (
        <CompressProgress
          isRunning={isRunning}
          isDone={isDone}
          jobStatus={jobStatus}
          jobProgress={jobProgress}
          jobCurrentFile={jobCurrentFile}
          jobError={jobError}
          startError={startError}
          onCancel={handleCancel}
          labels={FIX_LABELS}
          jobId={jobId}
          canRetry={canRetryCpu(job)}
          onRetried={startJobPoll}
        />
      )}

      {body}

      <SelectionBar
        count={selected.size}
        bytes={sumSizeOf(filteredFiles ?? [], selected)}
        onClear={selectNone}
      >
        <Button
          variant="outline"
          size="sm"
          disabled={selected.size === orderedIds.length}
          onClick={() => selectAllIds(orderedIds)}
        >
          Select all
        </Button>
        <TapHint content={hasFix ? undefined : "Pick at least one fix"}>
          <Button
            size="sm"
            onClick={handleStart}
            disabled={!hasFix || isRunning || starting}
            title={!hasFix ? "Pick at least one fix" : undefined}
          >
            {starting ? (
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
