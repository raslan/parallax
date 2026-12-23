import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { Film, Merge, SearchX } from "lucide-react";
import { EmptyState } from "@/components/EmptyState";
import { GridSkeleton } from "@/components/Skeletons";
import { ShellBody } from "@/components/browse/ShellBody";
import { VideoFileBrowser } from "@/components/files/VideoFileBrowser";
import { api, compressApi, qk, spliceApi } from "@/lib/api";
import { getErrorMessage } from "@/lib/api/client";
import type { VideoFile } from "@/types/file";
import { ColHeader, FileListHeader, type SortDir } from "@/components/FileSelectGrid";
import { applySortDir, filterByFilename } from "@/lib/fileGrid";
import { CompressProgress } from "@/components/compress/CompressProgress";
import { useQueryBuilder } from "@/hooks/useQueryBuilder";
import { useScrollParent } from "@/hooks/useScrollParent";
import { useShellVideoFiles } from "@/hooks/useShellFiles";
import { videoFields } from "@/lib/videoFields";
import { VideoPlayerModal } from "@/components/VideoPlayerModal";
import { SelectionBar } from "@/components/SelectionBar";
import { TapHint } from "@/components/TapHint";
import { sumSizeOf } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { useGridSize } from "@/hooks/useGridSize";
import { useJobPoll } from "@/hooks/useJobPoll";
import { RetryCpuButton } from "@/components/jobs/RetryCpuButton";
import { canRetryCpu } from "@/lib/retryCpu";
import { useLiveCatalogue } from "@/hooks/useLiveCatalogue";
import { useDropHiddenPicks, useSelection } from "@/hooks/useSelection";
import { useSort } from "@/hooks/useSort";
import {
  defaultOutputName,
  moveById,
  sortOrder,
  syncOrder,
  type SortMode,
} from "@/lib/spliceOrder";
import { MergeSheet } from "./MergeSheet";

const MERGE_LABELS = {
  done: "Merge complete",
  failed: "Merge failed",
  running: (file: string) => `Merging: ${file}`,
};

type SortKey = "filename" | "codec" | "duration" | "size";

const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: "filename", label: "Name" },
  { value: "codec", label: "Codec" },
  { value: "duration", label: "Duration" },
  { value: "size", label: "Size" },
];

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

export function MergeTab() {
  const queryClient = useQueryClient();
  const [scroller, pageRef] = useScrollParent();
  const builder = useQueryBuilder(videoFields);
  const { evaluate } = builder;
  const { shell, libraryId, files } = useShellVideoFiles("splice");
  const { selected, setSelected } = useSelection();
  const marqueeBase = useRef<ReadonlySet<number>>(new Set());
  const [order, setOrder] = useState<number[]>([]);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [sortMode, setSortMode] = useState<SortMode | null>(null);
  const [reverse, setReverse] = useState(false);

  const [nameOverride, setNameOverride] = useState<string | null>(null);
  const [outputDir, setOutputDir] = useState<string | null>(null);
  const [chapters, setChapters] = useState(true);
  const [codec, setCodec] = useState("h264");
  const [crfOverride, setCrfOverride] = useState<number | null>(null);
  const [speed, setSpeed] = useState("medium");
  const [referenceId, setReferenceId] = useState<number | null>(null);
  const [forceCpu, setForceCpu] = useState(false);
  const [audioPicks, setAudioPicks] = useState<Record<number, number>>({});
  const [keepSubtitles, setKeepSubtitles] = useState(false);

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

  const { data: codecs = [] } = useQuery({
    queryKey: qk.compressCodecs(),
    queryFn: () => compressApi.codecs(),
  });
  const codecInfo = codecs.find((c) => c.id === codec);
  const crf = crfOverride ?? codecInfo?.default_crf ?? 23;

  // A merge is of one library: opening another starts a new one.
  const [mergeLibrary, setMergeLibrary] = useState(libraryId);
  if (mergeLibrary !== libraryId) {
    setMergeLibrary(libraryId);
    setSelected(new Set());
    setOrder([]);
    setSheetOpen(false);
    setReferenceId(null);
    setOutputDir(null);
    setAudioPicks({});
  }

  const byId = useMemo(() => new Map((files ?? []).map((f) => [f.id, f])), [files]);

  const displayFiles = useMemo(
    () => (files ? sortFiles(files, sortKey, sortDir) : null),
    [files, sortKey, sortDir],
  );
  const filteredFiles = useMemo(
    () =>
      displayFiles
        ? filterByFilename(
            displayFiles.filter((f) => evaluate(f)),
            search,
          )
        : null,
    [displayFiles, evaluate, search],
  );

  // `order` needs no pruning: `orderedFiles` skips missing ids and the next `syncOrder` drops them.
  const visibleIds = useMemo(() => (filteredFiles ?? []).map((f) => f.id), [filteredFiles]);
  useDropHiddenPicks(setSelected, visibleIds);

  // Selection changes also re-sync the merge order in the same handler.
  const applySelection = (next: Set<number>) => {
    setSelected(next);
    setOrder((prev) => syncOrder(prev, next, byId));
    if (referenceId != null && !next.has(referenceId)) setReferenceId(null);
  };
  // Drag-to-select goes through `applySelection` too, so the merge order stays in step.
  const marqueeProps = {
    onMarqueeStart: (additive: boolean) => {
      marqueeBase.current = additive ? new Set(selected) : new Set();
    },
    onMarquee: (keys: readonly (string | number)[]) =>
      applySelection(new Set([...marqueeBase.current, ...(keys as readonly number[])])),
  };
  const toggleFile = (id: number) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    applySelection(next);
  };
  const selectAll = () => filteredFiles && applySelection(new Set(filteredFiles.map((f) => f.id)));
  const selectNone = () => applySelection(new Set());

  const orderedFiles = useMemo(
    () => order.map((id) => byId.get(id)).filter((f): f is VideoFile => !!f),
    [order, byId],
  );
  const ids = orderedFiles.map((f) => f.id);
  // A reference whose file left the selection (live refetch prune) falls back to the first.
  const activeReferenceId = referenceId != null && ids.includes(referenceId) ? referenceId : null;
  // Only the picks of files still in the merge.
  const picks = Object.fromEntries(
    ids.flatMap((id) => (audioPicks[id] === undefined ? [] : [[id, audioPicks[id]]])),
  );

  const effectiveName = nameOverride ?? defaultOutputName(orderedFiles);
  // Each preflight ffprobes every selected file, so don't fire one per keystroke.
  const settledName = useDebouncedValue(effectiveName.trim(), 400);
  const nameSettling = settledName !== effectiveName.trim();

  const {
    data: preflight,
    isFetching: preflightLoading,
    error: preflightErr,
  } = useQuery({
    queryKey: qk.splicePreflight(ids, {
      referenceId: activeReferenceId,
      name: settledName,
      codec,
      outputDir,
      audioTracks: picks,
      subtitles: keepSubtitles,
    }),
    queryFn: () =>
      spliceApi.preflight({
        file_ids: ids,
        audio_tracks: picks,
        subtitles: keepSubtitles,
        reference_file_id: activeReferenceId,
        output_name: settledName || null,
        output_dir: outputDir,
        codec,
      }),
    enabled: sheetOpen && ids.length >= 2,
    placeholderData: keepPreviousData,
    retry: false,
  });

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
  const resumeMerge = useEffectEvent((jobs: NonNullable<typeof allJobs>) =>
    resumeJobPoll(jobs, (j) => j.type === "splice_merge"),
  );
  useEffect(() => {
    if (allJobs) resumeMerge(allJobs);
  }, [allJobs]);

  const handleMerge = async () => {
    if (!preflight || starting) return;
    setStarting(true);
    setStartError(null);
    try {
      const { job_id } = await spliceApi.merge({
        file_ids: ids,
        output_name: effectiveName.trim(),
        output_dir: outputDir,
        chapters,
        audio_tracks: picks,
        subtitles: keepSubtitles,
        reencode:
          preflight.verdict === "reencode"
            ? {
                codec,
                crf,
                speed,
                reference_file_id: preflight.reference_file_id,
                force_cpu: forceCpu,
              }
            : null,
      });
      startJobPoll(job_id);
      setSheetOpen(false);
      applySelection(new Set());
      setNameOverride(null);
      setOutputDir(null);
      setAudioPicks({});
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

  const isRunning = jobStatus === "running" || jobStatus === "pending";
  const isDone = jobStatus === "completed" || jobStatus === "failed" || jobStatus === "cancelled";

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

  return (
    <div ref={pageRef} className="flex flex-col gap-6">
      {playingFile && (
        <VideoPlayerModal
          file={playingFile}
          streamUrl={api.streamUrl(playingFile.id)}
          subtitleTracksUrl={api.subtitleTracksUrl(playingFile.id)}
          onClose={() => setPlayingFile(null)}
        />
      )}

      <p className="text-sm text-muted-foreground">
        Join videos into one new file, in the order you choose. Originals are moved to{" "}
        <code className="font-mono text-xs">_originals/</code>.
      </p>

      {(isRunning || isDone) && jobId != null && (
        <div className="space-y-2">
          <CompressProgress
            isRunning={isRunning}
            isDone={isDone}
            jobStatus={jobStatus}
            jobProgress={jobProgress}
            jobCurrentFile={jobCurrentFile}
            jobError={jobError}
            startError={startError}
            onCancel={handleCancel}
            labels={MERGE_LABELS}
          />
          {canRetryCpu(job) && jobId != null && (
            <RetryCpuButton
              jobId={jobId}
              onRetried={startJobPoll}
              helperText="The GPU encoder failed. Your files are untouched."
            />
          )}
        </div>
      )}

      {body}

      <SelectionBar
        count={selected.size}
        bytes={sumSizeOf(files ?? [], selected)}
        onClear={selectNone}
      >
        <Button
          variant="outline"
          size="sm"
          disabled={selected.size === visibleIds.length}
          onClick={selectAll}
        >
          Select all
        </Button>
        <TapHint content={selected.size < 2 ? "Select at least two files" : undefined}>
          <Button
            size="sm"
            onClick={() => setSheetOpen(true)}
            disabled={selected.size < 2 || isRunning}
            title={selected.size < 2 ? "Select at least two files" : undefined}
          >
            <Merge className="h-4 w-4 mr-2" />
            Merge
          </Button>
        </TapHint>
      </SelectionBar>

      <MergeSheet
        open={sheetOpen && ids.length >= 2}
        onOpenChange={setSheetOpen}
        files={orderedFiles}
        preflight={preflight}
        preflightLoading={preflightLoading || nameSettling}
        codecs={codecs}
        outputName={effectiveName}
        onOutputNameChange={setNameOverride}
        chapters={chapters}
        onChaptersChange={setChapters}
        codec={codec}
        onCodecChange={(c) => {
          setCodec(c);
          setCrfOverride(null);
        }}
        crf={crf}
        onCrfChange={setCrfOverride}
        speed={speed}
        onSpeedChange={setSpeed}
        referenceId={activeReferenceId}
        onReferenceChange={setReferenceId}
        sortMode={sortMode}
        reverse={reverse}
        onSort={(mode) => {
          setSortMode(mode);
          setOrder((prev) => sortOrder(prev, byId, mode, reverse));
        }}
        onReverse={() => {
          setReverse((r) => !r);
          setOrder((prev) => [...prev].reverse());
        }}
        onReorder={(from, to) => {
          const fromId = orderedFiles[from]?.id;
          const toId = orderedFiles[to]?.id;
          if (fromId === undefined || toId === undefined) return;
          setSortMode(null);
          setOrder((prev) => moveById(prev, fromId, toId));
        }}
        onRemove={(id) => {
          const next = new Set(selected);
          next.delete(id);
          applySelection(next);
        }}
        starting={starting}
        startError={isDone ? null : startError}
        onMerge={handleMerge}
        preflightError={preflightErr ? getErrorMessage(preflightErr) : null}
        forceCpu={forceCpu}
        onForceCpuChange={setForceCpu}
        outputDir={outputDir}
        onOutputDirChange={setOutputDir}
        audioPicks={audioPicks}
        onPickAudio={(id, ordinal) => setAudioPicks((prev) => ({ ...prev, [id]: ordinal }))}
        keepSubtitles={keepSubtitles}
        onKeepSubtitlesChange={setKeepSubtitles}
      />
    </div>
  );
}
