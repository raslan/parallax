import { useState, useEffect, useMemo, useRef } from "react";
import { Film, Zap, Loader2, TrendingDown, TrendingUp, Minus, SearchX } from "lucide-react";
import { EmptyState, NoLibrariesState } from "@/components/EmptyState";
import { QueryError } from "@/components/QueryError";
import { ToolbarSearch, ViewToggle } from "@/components/DataToolbar";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { compressApi, api, qk } from "@/lib/api";
import { useJobPoll } from "@/hooks/useJobPoll";
import { useSelection, useSelectionOrder } from "@/hooks/useSelection";
import { useSort } from "@/hooks/useSort";
import type { VideoFile } from "@/types/file";
import type { CompressAudioOptions, EncoderFamilies } from "@/types/compress";
import { estimateLabel, estimateVideoSize } from "@/lib/compressEstimate";
import { DEFAULT_AUDIO_PICK, estimateAudioBytes, type AudioPick } from "@/lib/compressAudio";
import { VideoPlayerModal } from "@/components/VideoPlayerModal";
import { VideoThumbnail } from "@/components/VideoThumbnail";
import { PageGrid } from "@/components/PageGrid";
import { GridSizeControl } from "@/components/GridSizeControl";
import { useGridSize } from "@/hooks/useGridSize";
import { CompressEstimatePanel } from "@/components/compress/CompressEstimatePanel";
import { CompressProgress } from "@/components/compress/CompressProgress";
import { SelectionBar } from "@/components/SelectionBar";
import { SmartSelect, type SmartSelectOption } from "@/components/SmartSelect";
import { Tip } from "@/components/Tip";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { formatSize } from "@/lib/format";
import { canRetryCpu } from "@/lib/retryCpu";
import {
  FileGridCard,
  FileListHeader,
  FileListRow,
  ColHeader,
  SortDir,
} from "@/components/FileSelectGrid";
import { filterByFilename, applySortDir } from "@/lib/fileGrid";
import { useLiveFiles } from "@/hooks/useLiveFiles";
import { PageTitle } from "@/components/PageTitle";

// ── Estimation ────────────────────────────────────────────────────────────────

// Resolution-name convention: the number names the SHORT side in landscape
// orientation (1080p = height 1080, the short side; 4K = height 2160, the
// short side) — applied to whichever side is actually shorter so portrait
// sources are capped correctly too. Follows backend `_scale_filter` in compressor.py.
function exceedsMaxResolution(f: VideoFile, maxShortSide: number | null): boolean {
  if (!maxShortSide || !f.file_width || !f.file_height) return false;
  return Math.min(f.file_width, f.file_height) > maxShortSide;
}

/** Everything the estimate depends on: the video settings plus what is picked for audio. */
type EncodeSettings = {
  codec: string;
  crf: number;
  speed: string;
  maxShortSide: number | null;
  audio: AudioPick;
  audioOptions: CompressAudioOptions | undefined;
  /** The encoder family per output codec; undefined until loaded. */
  families: EncoderFamilies | undefined;
};

// The video part of a file is estimated from its bitrate density and the active encoder
// (`estimateVideoSize`); its audio is taken out first and added back at what the audio pick makes
// of it (`estimateAudioBytes`). `rough` means the flat per-codec table was used instead.
function estimate(f: VideoFile, enc: EncodeSettings): { bytes: number; rough: boolean } {
  const audio = estimateAudioBytes(f.audio_tracks, f.duration, enc.audio, enc.audioOptions);
  return estimateVideoSize(
    {
      size: f.size,
      codecName: f.codec_name,
      videoBitrate: f.video_bitrate,
      width: f.file_width,
      height: f.file_height,
      fps: f.file_fps,
      duration: f.duration,
      targetCodec: enc.codec,
      crf: enc.crf,
      speed: enc.speed,
      maxShortSide: enc.maxShortSide,
      audioBefore: audio.before,
      audioAfter: audio.after,
    },
    enc.families,
  );
}

/** The estimated bytes of a set of files, and how many of them are rough guesses. */
function sumEstimates(files: VideoFile[], enc: EncodeSettings): { bytes: number; rough: number } {
  let bytes = 0;
  let rough = 0;
  for (const f of files) {
    const est = estimate(f, enc);
    bytes += est.bytes;
    if (est.rough) rough += 1;
  }
  return { bytes, rough };
}

function estimateSize(f: VideoFile, enc: EncodeSettings): number {
  return estimate(f, enc).bytes;
}

function savingsPct(f: VideoFile, enc: EncodeSettings): number {
  const est = estimateSize(f, enc);
  return f.size > 0 ? Math.round((1 - est / f.size) * 100) : 0;
}

const TONE_CLASS = {
  grow: "text-red-400",
  shrink: "text-green-400",
  same: "text-muted-foreground",
  none: "text-muted-foreground/50",
} as const;
// The selection bar's badge: the same wording and tone as a row, on a tinted background.
const BADGE_TONE = {
  grow: "text-red-400 bg-red-400/10",
  shrink: "text-green-400 bg-green-400/10",
  same: "text-muted-foreground",
  none: "text-muted-foreground",
} as const;
const ROUGH_HINT =
  "Rough estimate: Parallax has no measured model for this file or encoder, so it uses a flat guess per codec.";

// ── Sort ──────────────────────────────────────────────────────────────────────

type SortKey = "filename" | "codec" | "duration" | "size" | "savings";

function sortFiles(
  files: VideoFile[],
  key: SortKey,
  dir: SortDir,
  enc: EncodeSettings,
): VideoFile[] {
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
      case "savings":
        va = savingsPct(a, enc);
        vb = savingsPct(b, enc);
        break;
    }
    return va < vb ? -1 : va > vb ? 1 : 0;
  });
  return applySortDir(sorted, dir);
}

// ── Main page ─────────────────────────────────────────────────────────────────

export function Compress() {
  const queryClient = useQueryClient();
  const [libraryId, setLibraryId] = useState<number | null>(null);

  const [codec, setCodec] = useState("hevc");
  const [crf, setCrf] = useState(28);
  const [speed, setSpeed] = useState("medium");
  const [keepOriginal, setKeepOriginal] = useState(true);
  const [maxResolution, setMaxResolution] = useState<string>("original");
  const [audioPick, setAudioPick] = useState<AudioPick>(DEFAULT_AUDIO_PICK);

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
  const { sortKey, sortDir, toggleSort: handleSort } = useSort<SortKey>("filename");
  const [playingFile, setPlayingFile] = useState<VideoFile | null>(null);

  const [search, setSearch] = useState("");
  const [starting, setStarting] = useState(false);

  const { data: libraries = [] } = useQuery({
    queryKey: qk.libraries(),
    queryFn: () => api.getLibraries(),
  });
  const { data: codecs = [] } = useQuery({
    queryKey: qk.compressCodecs(),
    queryFn: () => compressApi.codecs(),
  });
  const { data: resolutions = [] } = useQuery({
    queryKey: qk.compressResolutions(),
    queryFn: () => compressApi.resolutions(),
  });
  const { data: audioOptions } = useQuery({
    queryKey: qk.compressAudioOptions(),
    queryFn: () => compressApi.audioOptions(),
  });
  const { data: families } = useQuery({
    queryKey: qk.compressEncoderFamilies(),
    queryFn: () => compressApi.encoderFamilies(),
    staleTime: Infinity,
  });
  const maxShortSide = useMemo(
    () => resolutions.find((r) => r.id === maxResolution)?.max_short_side ?? null,
    [resolutions, maxResolution],
  );
  const enc = useMemo<EncodeSettings>(
    () => ({ codec, crf, speed, maxShortSide, audio: audioPick, audioOptions, families }),
    [codec, crf, speed, maxShortSide, audioPick, audioOptions, families],
  );
  // The speed presets only change an NVENC or software encode; QSV and VAAPI have none.
  const showSpeed = !["qsv", "vaapi"].includes(families?.[codec] ?? "");

  // Default to the first library once they load.
  useEffect(() => {
    if (libraryId == null && libraries.length > 0) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setLibraryId(libraries[0]!.id);
    }
  }, [libraries, libraryId]);

  // Seed codec + CRF from the codec list once (prefers hevc). A `useQuery`
  // refetch changes the array identity — guard so it doesn't clobber the
  // user's later codec/CRF choice.
  const codecSeeded = useRef(false);
  useEffect(() => {
    if (codecs.length === 0 || codecSeeded.current) return;
    codecSeeded.current = true;
    const first = codecs.find((x) => x.id === "hevc") ?? codecs[0]!;
    setCodec(first.id);
    setCrf(first.default_crf);
  }, [codecs]);

  const {
    data: files = null,
    isLoading: loadingFiles,
    error: filesError,
    refetch: refetchFiles,
  } = useQuery({
    queryKey: qk.compressFiles(libraryId ?? -1),
    queryFn: () => compressApi.libraryFiles(libraryId as number),
    enabled: libraryId != null,
  });

  // Clear selection when switching libraries.
  useEffect(() => {
    setSelected(new Set());
  }, [libraryId, setSelected]);

  // Prune selection to still-existing files after a live refetch.
  useEffect(() => {
    if (!files) return;
    setSelected((prev) => {
      const next = new Set([...prev].filter((id) => files.some((f) => f.id === id)));
      return next.size === prev.size ? prev : next;
    });
  }, [files, setSelected]);

  const handleCodecChange = (id: string) => {
    setCodec(id);
    const def = codecs.find((c) => c.id === id)?.default_crf ?? 23;
    setCrf(def);
  };

  const crfRange = useMemo(() => {
    const c = codecs.find((x) => x.id === codec);
    return c ? { min: c.crf_min, max: c.crf_max } : { min: 0, max: 51 };
  }, [codec, codecs]);

  const displayFiles = useMemo(
    () => (files ? sortFiles(files, sortKey, sortDir, enc) : null),
    [files, sortKey, sortDir, enc],
  );
  const filteredFiles = useMemo(
    () => (displayFiles ? filterByFilename(displayFiles, search) : null),
    [displayFiles, search],
  );
  const orderedIds = useMemo(() => (filteredFiles ?? []).map((f) => f.id), [filteredFiles]);
  useSelectionOrder(setOrder, orderedIds);

  const selectAll = () => filteredFiles && selectAllIds(filteredFiles.map((f) => f.id));
  // Each quick selection with its totals; the estimate depends on the settings, so
  // this recomputes on a settings change but not on every selection change.
  const smartSets = useMemo(() => {
    const all = filteredFiles ?? [];
    const set = (id: string, label: string, hint: string, pick: (f: VideoFile) => boolean) => {
      const picked = all.filter(pick);
      return {
        id,
        label,
        hint,
        ids: picked.map((f) => f.id),
        count: picked.length,
        bytes: picked.reduce((s, f) => s + f.size, 0),
        estBytes: picked.reduce((s, f) => s + estimateSize(f, enc), 0),
      };
    };
    const codecLabel = codecs.find((c) => c.id === codec)?.label ?? codec.toUpperCase();
    const capLabel = resolutions.find((r) => r.id === maxResolution)?.label ?? maxResolution;
    return [
      set(
        "codec",
        `not ${codecLabel}`,
        `Files not already encoded as ${codecLabel}`,
        (f) => f.codec_name?.toLowerCase() !== codec,
      ),
      ...(maxShortSide != null
        ? [
            set("res", `above ${capLabel}`, `Files larger than ${capLabel}`, (f) =>
              exceedsMaxResolution(f, maxShortSide),
            ),
          ]
        : []),
      set("big", "over 1 GB", "Files larger than 1 GB", (f) => f.size > 1024 ** 3),
    ];
  }, [filteredFiles, codecs, codec, enc, maxShortSide, resolutions, maxResolution]);
  const smartOptions: SmartSelectOption[] = smartSets.map(({ ids, ...s }) => ({
    ...s,
    active: ids.length > 0 && ids.length === selected.size && ids.every((id) => selected.has(id)),
    onSelect: () => setSelected(new Set(ids)),
  }));
  const selectedFiles = useMemo(
    () => (filteredFiles ?? []).filter((f) => selected.has(f.id)),
    [filteredFiles, selected],
  );

  // Selection stats
  const totalSourceSize = selectedFiles.reduce((s, f) => s + f.size, 0);
  const { bytes: totalEstSize, rough: totalRoughFiles } = sumEstimates(selectedFiles, enc);
  const totalSavingsPct =
    totalSourceSize > 0
      ? Math.round(((totalSourceSize - totalEstSize) / totalSourceSize) * 100)
      : 0;

  const totalLabel = estimateLabel(totalEstSize, totalSourceSize);
  const TotalIcon =
    totalLabel.tone === "grow" ? TrendingUp : totalLabel.tone === "shrink" ? TrendingDown : Minus;

  // Library-wide stats (all loaded files, not just selected)
  const libraryTotalSize = useMemo(() => (files ?? []).reduce((s, f) => s + f.size, 0), [files]);
  const { bytes: libraryEstSize, rough: libraryRoughFiles } = useMemo(
    () => sumEstimates(files ?? [], enc),
    [files, enc],
  );
  const librarySavingsPct =
    libraryTotalSize > 0
      ? Math.round(((libraryTotalSize - libraryEstSize) / libraryTotalSize) * 100)
      : 0;

  useLiveFiles("video", libraryId, () => {
    if (libraryId != null) {
      queryClient.invalidateQueries({ queryKey: qk.compressFiles(libraryId) });
    }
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
      if (job.status === "completed" && job.library_id != null) {
        queryClient.invalidateQueries({ queryKey: qk.compressFiles(job.library_id) });
      }
    },
  });

  // Resume polling any active compress job on mount
  const { data: allJobs } = useQuery({
    queryKey: qk.jobs(),
    queryFn: () => api.getJobs(100),
    refetchOnMount: "always",
  });
  useEffect(() => {
    if (allJobs) resumeJobPoll(allJobs, (j) => j.type === "compress");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allJobs]);

  const [startError, setStartError] = useState<string | null>(null);

  const handleStart = async () => {
    if (selectedFiles.length === 0 || starting) return;
    setStarting(true);
    setStartError(null);
    try {
      const { job_id } = await compressApi.start({
        file_ids: selectedFiles.map((f) => f.id),
        codec,
        crf,
        speed,
        keep_original: keepOriginal,
        max_resolution: maxResolution === "original" ? null : maxResolution,
        audio_mode: audioPick.mode,
        audio_quality: audioPick.quality,
        audio_stereo: audioPick.stereo,
      });
      startJobPoll(job_id);
    } catch (e: unknown) {
      setStartError(e instanceof Error ? e.message : String(e));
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

  return (
    <div className="p-4 md:p-8 space-y-6 md:h-full flex flex-col">
      {playingFile && (
        <VideoPlayerModal
          file={playingFile}
          streamUrl={api.streamUrl(playingFile.id)}
          subtitleTracksUrl={api.subtitleTracksUrl(playingFile.id)}
          onClose={() => setPlayingFile(null)}
        />
      )}

      {/* Header */}
      <div>
        <PageTitle>Compress</PageTitle>
        <p className="text-sm text-muted-foreground mt-1">
          Re-encode library files with modern codecs to reduce storage. Originals saved to{" "}
          <code className="font-mono text-xs">_originals/</code> when enabled.
        </p>
      </div>

      <CompressEstimatePanel
        libraries={libraries}
        libraryId={libraryId}
        onLibraryChange={setLibraryId}
        codecs={codecs}
        codec={codec}
        onCodecChange={handleCodecChange}
        speed={speed}
        onSpeedChange={setSpeed}
        showSpeed={showSpeed}
        crf={crf}
        onCrfChange={setCrf}
        crfRange={crfRange}
        keepOriginal={keepOriginal}
        onKeepOriginalChange={setKeepOriginal}
        resolutions={resolutions}
        maxResolution={maxResolution}
        onMaxResolutionChange={setMaxResolution}
        audioOptions={audioOptions}
        audio={audioPick}
        onAudioChange={setAudioPick}
        files={files}
        selectedCount={selected.size}
        libraryTotalSize={libraryTotalSize}
        libraryEstSize={libraryEstSize}
        librarySavingsPct={librarySavingsPct}
        totalSourceSize={totalSourceSize}
        totalEstSize={totalEstSize}
        totalSavingsPct={totalSavingsPct}
        libraryRoughFiles={libraryRoughFiles}
        totalRoughFiles={totalRoughFiles}
      />

      {/* Job progress */}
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
          jobId={jobId}
          canRetry={canRetryCpu(job)}
          onRetried={startJobPoll}
        />
      )}

      {/* Loading / error */}
      {loadingFiles && (
        <div className="flex items-center gap-3 text-muted-foreground/60 text-sm">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading library files…
        </div>
      )}
      {filesError && <QueryError error={filesError} onRetry={() => void refetchFiles()} />}

      {/* File list */}
      {filteredFiles && !loadingFiles && (
        <div className="flex-1 min-h-0 flex flex-col gap-3">
          {/* Toolbar */}
          <SmartSelect options={smartOptions} />
          <div className="flex items-center gap-3 flex-wrap shrink-0">
            <span className="text-sm text-muted-foreground">
              {filteredFiles.length} file{filteredFiles.length !== 1 ? "s" : ""}
              <span className="hidden text-muted-foreground/50 md:inline"> · drag to select</span>
            </span>
            <button
              onClick={selectAll}
              className="text-xs text-muted-foreground/60 hover:text-foreground transition-colors underline underline-offset-2"
            >
              All
            </button>
            <button
              onClick={selectNone}
              className="text-xs text-muted-foreground/60 hover:text-foreground transition-colors underline underline-offset-2"
            >
              None
            </button>
            <ToolbarSearch value={search} onChange={setSearch} />
            <div className="flex-1" />
            <ViewToggle value={viewMode} onChange={setViewMode} />
            {viewMode === "grid" && <GridSizeControl value={gridSize} onChange={setGridSize} />}
          </div>

          {filteredFiles.length === 0 ? (
            <EmptyState
              icon={search.trim() ? SearchX : Film}
              title={search.trim() ? "No files match your search" : "No files in this library"}
            />
          ) : viewMode === "grid" ? (
            <div className="flex-1 min-h-[200px]">
              <PageGrid
                {...marqueeProps}
                items={filteredFiles}
                getKey={(f) => f.id}
                mode="grid"
                itemHeight={180}
                itemAspectRatio={4 / 3}
                itemChromeHeight={48}
                minColumnWidth={gridSize}
                resetKey={`${libraryId}-${sortKey}-${sortDir}-${search}-${gridSize}`}
                renderItem={(f) => (
                  <FileGridCard
                    file={f}
                    selected={selected.has(f.id)}
                    onToggle={() => toggleFile(f.id)}
                    onPlay={() => setPlayingFile(f)}
                    badge={(() => {
                      const est = estimate(f, enc);
                      const label = estimateLabel(est.bytes, f.size);
                      return (
                        <span
                          title={est.rough ? ROUGH_HINT : undefined}
                          className={cn(
                            "text-3xs font-semibold px-1.5 py-0.5 rounded bg-black/60 font-mono",
                            TONE_CLASS[label.tone],
                          )}
                        >
                          {est.rough && label.tone !== "none" ? "~" : ""}
                          {label.text}
                        </span>
                      );
                    })()}
                  />
                )}
              />
            </div>
          ) : (
            <div className="flex-1 min-h-0 flex flex-col border border-border/50 rounded-lg overflow-hidden">
              {/* Headers */}
              <FileListHeader className="py-1.5 border-b border-border/30 bg-muted/20">
                <ColHeader
                  label="Filename"
                  sortKey="filename"
                  current={sortKey}
                  dir={sortDir}
                  onSort={handleSort}
                  className="flex-1"
                />
                <ColHeader
                  label="Codec"
                  sortKey="codec"
                  current={sortKey}
                  dir={sortDir}
                  onSort={handleSort}
                  className="w-14 justify-end shrink-0"
                />
                <ColHeader
                  label="Duration"
                  sortKey="duration"
                  current={sortKey}
                  dir={sortDir}
                  onSort={handleSort}
                  className="w-14 justify-end shrink-0"
                />
                <ColHeader
                  label="Current"
                  sortKey="size"
                  current={sortKey}
                  dir={sortDir}
                  onSort={handleSort}
                  className="w-16 justify-end shrink-0"
                />
                <span className="w-16 text-right shrink-0 text-3xs uppercase tracking-wider text-muted-foreground/40">
                  Estimated
                </span>
                <ColHeader
                  label="Savings"
                  sortKey="savings"
                  current={sortKey}
                  dir={sortDir}
                  onSort={handleSort}
                  className="w-24 justify-end shrink-0"
                />
              </FileListHeader>
              <div className="flex-1 min-h-[200px]">
                <PageGrid
                  {...marqueeProps}
                  items={filteredFiles}
                  getKey={(f) => f.id}
                  mode="list"
                  itemHeight={50}
                  resetKey={`${libraryId}-${sortKey}-${sortDir}-${search}`}
                  renderItem={(f) => (
                    <FileListRow
                      file={f}
                      selected={selected.has(f.id)}
                      onToggle={() => toggleFile(f.id)}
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
                      trailing={(() => {
                        const est = estimate(f, enc);
                        const label = estimateLabel(est.bytes, f.size);
                        return (
                          <>
                            <span
                              className={cn(
                                // Under the name no header says which size is which.
                                "text-xs shrink-0 w-16 text-right font-mono max-md:before:content-['→_']",
                                label.tone === "grow" ? "text-red-400" : "text-muted-foreground",
                              )}
                            >
                              {formatSize(est.bytes)}
                            </span>
                            <span
                              title={est.rough ? ROUGH_HINT : undefined}
                              className={cn(
                                "text-xs shrink-0 w-24 text-right font-semibold",
                                TONE_CLASS[label.tone],
                              )}
                            >
                              {est.rough && label.tone !== "none" ? "~" : ""}
                              {label.text}
                            </span>
                          </>
                        );
                      })()}
                    />
                  )}
                />
              </div>
            </div>
          )}
        </div>
      )}

      <SelectionBar
        count={selected.size}
        bytes={totalSourceSize}
        onClear={selectNone}
        summary={
          <span className="flex items-center gap-2 text-sm">
            <span aria-hidden className="text-muted-foreground">
              →
            </span>
            <span className="tabular-nums">{formatSize(totalEstSize)}</span>
            <Tip
              label={`Estimate. The real size can differ by about 20%.${
                totalRoughFiles > 0 ? " Some files use a rough guess." : ""
              }`}
            >
              <Badge
                variant="secondary"
                className={cn("font-mono text-xs", BADGE_TONE[totalLabel.tone])}
              >
                <TotalIcon aria-hidden className="h-3 w-3 mr-1" />
                {totalRoughFiles > 0 ? "~" : ""}
                {totalLabel.text}
                {totalRoughFiles > 0 && <span className="sr-only"> (rough estimate)</span>}
              </Badge>
            </Tip>
          </span>
        }
      >
        <Button size="sm" onClick={handleStart} disabled={isRunning || starting}>
          {starting ? (
            <Loader2 className="h-4 w-4 mr-2 animate-spin" />
          ) : (
            <Zap className="h-4 w-4 mr-2" />
          )}
          Compress
        </Button>
      </SelectionBar>

      {libraries.length === 0 && !loadingFiles && <NoLibrariesState kind="video" />}
    </div>
  );
}
