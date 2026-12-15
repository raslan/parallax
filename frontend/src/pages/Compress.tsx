import { useState, useEffect, useMemo, useRef } from "react";
import { Film, Zap, Loader2, TrendingDown, TrendingUp, Minus, SearchX } from "lucide-react";
import { EmptyState } from "@/components/EmptyState";
import { GridSkeleton } from "@/components/Skeletons";
import { ShellBody } from "@/components/browse/ShellBody";
import { VideoFileBrowser } from "@/components/files/VideoFileBrowser";
import { useShellVideoFiles } from "@/hooks/useShellFiles";
import { useQueryBuilder } from "@/hooks/useQueryBuilder";
import { useScrollParent } from "@/hooks/useScrollParent";
import { useLiveCatalogue } from "@/hooks/useLiveCatalogue";
import { videoFields } from "@/lib/videoFields";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { compressApi, api, qk } from "@/lib/api";
import { getErrorMessage } from "@/lib/api/client";
import { useJobPoll } from "@/hooks/useJobPoll";
import { useDropHiddenPicks, useSelection, useSelectionOrder } from "@/hooks/useSelection";
import { useSort } from "@/hooks/useSort";
import type { VideoFile } from "@/types/file";
import type { HeavyField } from "@/types/catalogue";
import type { CompressAudioOptions, EncoderFamilies } from "@/types/compress";
import { estimateLabel, estimateVideoSize } from "@/lib/compressEstimate";
import { DEFAULT_AUDIO_PICK, estimateAudioBytes, type AudioPick } from "@/lib/compressAudio";
import { VideoPlayerModal } from "@/components/VideoPlayerModal";
import { useGridSize } from "@/hooks/useGridSize";
import { CompressEstimatePanel } from "@/components/compress/CompressEstimatePanel";
import { CompressProgress } from "@/components/compress/CompressProgress";
import { SelectionBar, SelectionResultLead } from "@/components/SelectionBar";
import { SmartSelect, type SmartSelectOption } from "@/components/SmartSelect";
import { TapHint } from "@/components/TapHint";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { formatSize } from "@/lib/format";
import { canRetryCpu } from "@/lib/retryCpu";
import type { SortDir } from "@/components/FileSelectGrid";
import { FileListHeader, ColHeader } from "@/components/FileSelectGrid";
import { filterByFilename, applySortDir } from "@/lib/fileGrid";
import { PageTitle } from "@/components/PageTitle";

// Resolution-name convention: the number names the SHORT side in landscape
// orientation (1080p = height 1080, the short side; 4K = height 2160, the
// short side) — applied to whichever side is actually shorter so portrait
// sources are capped correctly too. Follows backend `_scale_filter` in compressor.py.
function exceedsMaxResolution(f: VideoFile, maxShortSide: number | null): boolean {
  if (!maxShortSide || !f.file_width || !f.file_height) return false;
  return Math.min(f.file_width, f.file_height) > maxShortSide;
}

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
const BADGE_TONE = {
  grow: "text-red-400 bg-red-400/10",
  shrink: "text-green-400 bg-green-400/10",
  same: "text-muted-foreground",
  none: "text-muted-foreground",
} as const;
const ROUGH_HINT =
  "Rough estimate: Parallax has no measured model for this file or encoder, so it uses a flat guess per codec.";

type SortKey = "filename" | "codec" | "duration" | "size" | "savings";

const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: "filename", label: "Name" },
  { value: "codec", label: "Codec" },
  { value: "duration", label: "Duration" },
  { value: "size", label: "Size" },
  { value: "savings", label: "Savings" },
];

// The estimate reads each file's audio tracks, which the slim catalogue row does not carry.
const COMPRESS_HEAVY: HeavyField[] = ["audio_tracks"];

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

export function Compress() {
  const queryClient = useQueryClient();
  const [scroller, pageRef] = useScrollParent();
  const builder = useQueryBuilder(videoFields);
  const { evaluate } = builder;
  const { shell, current, files, heavyQ } = useShellVideoFiles("compress", COMPRESS_HEAVY);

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

  // A file added, removed or changed in the open library: read its rows again.
  useLiveCatalogue("video", current?.libraries.find((l) => l.kind === "video")?.id);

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
    () =>
      files
        ? sortFiles(
            files.filter((f) => evaluate(f)),
            sortKey,
            sortDir,
            enc,
          )
        : null,
    [files, evaluate, sortKey, sortDir, enc],
  );
  const filteredFiles = useMemo(
    () => (displayFiles ? filterByFilename(displayFiles, search) : null),
    [displayFiles, search],
  );
  const orderedIds = useMemo(() => (filteredFiles ?? []).map((f) => f.id), [filteredFiles]);
  useSelectionOrder(setOrder, orderedIds);
  useDropHiddenPicks(setSelected, orderedIds);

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

  const totalSourceSize = selectedFiles.reduce((s, f) => s + f.size, 0);
  const { bytes: totalEstSize, rough: totalRoughFiles } = sumEstimates(selectedFiles, enc);
  const totalSavingsPct =
    totalSourceSize > 0
      ? Math.round(((totalSourceSize - totalEstSize) / totalSourceSize) * 100)
      : 0;

  const totalLabel = estimateLabel(totalEstSize, totalSourceSize);
  const TotalIcon =
    totalLabel.tone === "grow" ? TrendingUp : totalLabel.tone === "shrink" ? TrendingDown : Minus;

  // Stats for every file in view (scope and filters applied), not just the selected ones
  const viewTotalSize = useMemo(
    () => (filteredFiles ?? []).reduce((s, f) => s + f.size, 0),
    [filteredFiles],
  );
  const { bytes: viewEstSize, rough: viewRoughFiles } = useMemo(
    () => sumEstimates(filteredFiles ?? [], enc),
    [filteredFiles, enc],
  );
  const viewSavingsPct =
    viewTotalSize > 0 ? Math.round(((viewTotalSize - viewEstSize) / viewTotalSize) * 100) : 0;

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

  const estimateBadge = (f: VideoFile) => {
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
  };

  const estimateCells = (f: VideoFile) => {
    const est = estimate(f, enc);
    const label = estimateLabel(est.bytes, f.size);
    return (
      <>
        <span
          className={cn(
            "text-xs shrink-0 w-16 text-right font-mono stacked:before:content-['→_']",
            label.tone === "grow" ? "text-red-400" : "text-muted-foreground",
          )}
        >
          {formatSize(est.bytes)}
        </span>
        <span
          title={est.rough ? ROUGH_HINT : undefined}
          className={cn("text-xs shrink-0 w-24 text-right font-semibold", TONE_CLASS[label.tone])}
        >
          {est.rough && label.tone !== "none" ? "~" : ""}
          {label.text}
        </span>
      </>
    );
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
      {sortHeader("Current", "size", "w-16 justify-end shrink-0")}
      <span className="w-16 text-right shrink-0 text-3xs uppercase tracking-wider text-muted-foreground/40">
        Estimated
      </span>
      {sortHeader("Savings", "savings", "w-24 justify-end shrink-0")}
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
      error={heavyQ.error ? { error: heavyQ.error, retry: () => void heavyQ.refetch() } : null}
    >
      {!filteredFiles || heavyQ.isLoading ? (
        <GridSkeleton />
      ) : (
        <div className="space-y-3">
          <SmartSelect options={smartOptions} />
          {filteredFiles.length === 0 ? (
            <EmptyState
              icon={files && files.length > 0 ? SearchX : Film}
              title="No files found"
              description={
                files && files.length > 0
                  ? "No files match your filters."
                  : "No files in this folder."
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
              cardBadge={estimateBadge}
              listHeader={listHeader}
              trailing={estimateCells}
            />
          )}
        </div>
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
        <PageTitle>Compress</PageTitle>
        <p className="text-sm text-muted-foreground mt-1">
          Re-encode library files with modern codecs to reduce storage. Originals saved to{" "}
          <code className="font-mono text-xs">_originals/</code> when enabled.
        </p>
      </div>

      <CompressEstimatePanel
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
        files={filteredFiles}
        selectedCount={selected.size}
        viewTotalSize={viewTotalSize}
        viewEstSize={viewEstSize}
        viewSavingsPct={viewSavingsPct}
        totalSourceSize={totalSourceSize}
        totalEstSize={totalEstSize}
        totalSavingsPct={totalSavingsPct}
        viewRoughFiles={viewRoughFiles}
        totalRoughFiles={totalRoughFiles}
      />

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

      {body}

      <SelectionBar
        count={selected.size}
        bytes={totalSourceSize}
        onClear={selectNone}
        summary={
          <span className="flex items-center gap-2 text-sm">
            <SelectionResultLead />
            <span className="tabular-nums">{formatSize(totalEstSize)}</span>
            <TapHint
              content={`Estimate. The real size can differ by about 20%.${
                totalRoughFiles > 0 ? " Some files use a rough guess." : ""
              }`}
              tooltip
            >
              <Badge
                variant="secondary"
                className={cn("touch-target font-mono text-xs", BADGE_TONE[totalLabel.tone])}
              >
                <TotalIcon aria-hidden className="h-3 w-3 mr-1" />
                {totalRoughFiles > 0 ? "~" : ""}
                {totalLabel.text}
                {totalRoughFiles > 0 && <span className="sr-only"> (rough estimate)</span>}
              </Badge>
            </TapHint>
          </span>
        }
      >
        <Button
          variant="outline"
          size="sm"
          disabled={selected.size === orderedIds.length}
          onClick={() => selectAllIds(orderedIds)}
        >
          Select all
        </Button>
        <Button size="sm" onClick={handleStart} disabled={isRunning || starting}>
          {starting ? (
            <Loader2 className="h-4 w-4 mr-2 animate-spin" />
          ) : (
            <Zap className="h-4 w-4 mr-2" />
          )}
          Compress
        </Button>
      </SelectionBar>
    </div>
  );
}
