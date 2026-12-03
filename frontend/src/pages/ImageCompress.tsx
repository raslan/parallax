import { useEffect, useMemo, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Images as ImagesIcon, Loader2, SearchX, TrendingDown, Zap } from "lucide-react";
import { api, compressApi, imageApi, imageCompressApi, qk } from "@/lib/api";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { useJobPoll } from "@/hooks/useJobPoll";
import { useLiveClips } from "@/hooks/useLiveClips";
import { useLiveFiles } from "@/hooks/useLiveFiles";
import { useGridSize } from "@/hooks/useGridSize";
import { useSelection, useSelectionOrder } from "@/hooks/useSelection";
import { useSort } from "@/hooks/useSort";
import type { ImageFile } from "@/types/image";
import type {
  ImageCompressEstimateResponse,
  ImageCompressFormat,
  ImageCompressLivePhotos,
} from "@/types/imageCompress";
import { EmptyState, NoLibrariesState } from "@/components/EmptyState";
import { QueryError } from "@/components/QueryError";
import { ToolbarSearch, ViewToggle } from "@/components/DataToolbar";
import { useConfirm } from "@/hooks/useConfirm";
import { GridSizeControl } from "@/components/GridSizeControl";
import { ImageThumbnail } from "@/components/ImageThumbnail";
import { ImageViewerModal } from "@/components/ImageViewerModal";
import { SelectionBar } from "@/components/SelectionBar";
import { SmartSelect, type SmartSelectOption } from "@/components/SmartSelect";
import { Tip } from "@/components/Tip";
import { PageGrid } from "@/components/PageGrid";
import { CompressProgress } from "@/components/compress/CompressProgress";
import { ImageCompressPanel } from "@/components/image-compress/ImageCompressPanel";
import { LivePhotoPrompt } from "@/components/image-compress/LivePhotoPrompt";
import {
  ColHeader,
  FileGridCard,
  FileListHeader,
  FileListRow,
  type SortDir,
} from "@/components/FileSelectGrid";
import { applySortDir, filterByFilename } from "@/lib/fileGrid";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageTitle } from "@/components/PageTitle";
import { cn } from "@/lib/utils";
import { formatSize, sumSizeOf } from "@/lib/format";
import {
  aggregateEstimate,
  cappedSize,
  countConverted,
  FORMAT_LABEL,
  formatGroup,
  liveKeepClipAllowed,
} from "@/lib/imageCompress";

type SortKey = "filename" | "size" | "pixels" | "savings";

const FETCH_ALL_PAGE_SIZE = 10000;
/** How many library images are sent for the "if all selected" estimate. */
const LIBRARY_SAMPLE_IDS = 200;
const BIG_FILE_BYTES = 5 * 1024 * 1024;
const ESTIMATE_DEBOUNCE_MS = 400;

const COMPRESS_LABELS = {
  done: "Compression complete",
  failed: "Compression failed",
  running: (file: string) => `Compressing: ${file}`,
};

const pixels = (f: ImageFile) => (f.width ?? 0) * (f.height ?? 0);
const dimsLabel = (f: ImageFile) => (f.width && f.height ? `${f.width}×${f.height}` : "—");

/** The sampled out/in ratio of an image's format group; null while that group has no estimate. */
function groupRatio(estimate: ImageCompressEstimateResponse | undefined, extension: string) {
  const g = estimate?.groups[formatGroup(extension)];
  return g?.estimated && g.size_in > 0 ? g.size_out / g.size_in : null;
}

/** "-45%" / "+12%" for one image, or null while there is no estimate for its group. */
function badgeFor(ratio: number | null): { text: string; tone: "good" | "grow" | "flat" } | null {
  if (ratio === null) return null;
  const pct = Math.round((1 - ratio) * 100);
  if (ratio > 1) return { text: `+${Math.abs(pct)}%`, tone: "grow" };
  return pct > 0 ? { text: `-${pct}%`, tone: "good" } : { text: "—", tone: "flat" };
}

const TONE_CLASS = {
  good: "text-green-400",
  grow: "text-red-400",
  flat: "text-muted-foreground/60",
};

interface EstimateParams {
  ids: number[];
  format: ImageCompressFormat;
  quality: number;
  cap: number | null;
  strip: boolean;
}

/** A stable string for a set of estimate parameters (the query key, so id order does not matter). */
const estimateParamsKey = (p: EstimateParams) =>
  JSON.stringify(qk.imageCompressEstimate(p.ids, p.format, p.quality, p.cap, p.strip));

/** `count` ids spread evenly over `ids` (all of them when there are fewer). */
function spread(ids: number[], count: number): number[] {
  if (ids.length <= count) return ids;
  return Array.from({ length: count }, (_, i) => ids[Math.floor((i * ids.length) / count)]!);
}

export function ImageCompress() {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const [libraryId, setLibraryId] = useState<number | null>(null);
  const [format, setFormat] = useState<ImageCompressFormat>("same");
  const [quality, setQuality] = useState(80);
  const [maxResolution, setMaxResolution] = useState("original");
  const [strip, setStrip] = useState(false);
  const [keepOriginal, setKeepOriginal] = useState(true);
  const [livePref, setLivePref] = useState<ImageCompressLivePhotos>("keep_clip");
  const [skipped, setSkipped] = useState<{ id: number; reason: string }[]>([]);

  const { selected, setSelected, toggle, selectAll, selectNone, setOrder, marqueeProps } =
    useSelection<number>();
  const { sortKey, sortDir, toggleSort } = useSort<SortKey>("filename");
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [gridSize, setGridSize] = useGridSize(200);
  const [search, setSearch] = useState("");
  const [viewing, setViewing] = useState<ImageFile | null>(null);

  const { data: libraries = [] } = useQuery({
    queryKey: qk.imageLibraries(),
    queryFn: () => imageApi.listLibraries(),
  });
  const { data: resolutions = [] } = useQuery({
    queryKey: qk.compressResolutions(),
    queryFn: () => compressApi.resolutions(),
  });
  const maxShortSide = resolutions.find((r) => r.id === maxResolution)?.max_short_side ?? null;

  useEffect(() => {
    if (libraryId == null && libraries.length > 0) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setLibraryId(libraries[0]!.id);
    }
  }, [libraries, libraryId]);

  const {
    data: files = null,
    isLoading: loadingFiles,
    error: filesError,
    refetch: refetchFiles,
  } = useQuery({
    queryKey: qk.images({ compressLibrary: libraryId }),
    queryFn: async () =>
      (
        await imageApi.listImages({
          library_id: libraryId as number,
          page: 1,
          page_size: FETCH_ALL_PAGE_SIZE,
          sort_by: "filename",
          sort_dir: "asc",
        })
      ).items,
    enabled: libraryId != null,
  });

  const changeLibrary = (id: number) => {
    setLibraryId(id);
    setSelected(new Set());
    setSkipped([]);
  };

  useEffect(() => {
    if (!files) return;
    setSelected((prev) => {
      const ids = new Set(files.map((f) => f.id));
      const next = new Set([...prev].filter((id) => ids.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [files, setSelected]);

  useLiveFiles("image", libraryId, () => {
    void qc.invalidateQueries({ queryKey: qk.images() });
  });

  // ── Savings estimate: a debounced sample encode on the server ─────────────────
  // Everything the dock shows and the job starts on is the selection the search leaves visible.
  const visible = useMemo(() => (files ? filterByFilename(files, search) : null), [files, search]);
  const selectedFiles = useMemo(
    () => (visible ?? []).filter((f) => selected.has(f.id)),
    [visible, selected],
  );
  const estimateIds = useMemo(() => {
    if (!files) return [];
    return selectedFiles.length > 0
      ? selectedFiles.map((f) => f.id)
      : spread(
          files.map((f) => f.id),
          LIBRARY_SAMPLE_IDS,
        );
  }, [files, selectedFiles]);
  const estimateParams = useMemo<EstimateParams>(
    () => ({ ids: estimateIds, format, quality, cap: maxShortSide, strip }),
    [estimateIds, format, quality, maxShortSide, strip],
  );
  const settled = useDebouncedValue(estimateParams, ESTIMATE_DEBOUNCE_MS);
  const {
    data: estimate,
    isFetching: estimating,
    isPlaceholderData,
  } = useQuery({
    queryKey: qk.imageCompressEstimate(
      settled.ids,
      settled.format,
      settled.quality,
      settled.cap,
      settled.strip,
    ),
    // The signal lets a superseded request be aborted instead of running on in the server.
    queryFn: ({ signal }) =>
      imageCompressApi.estimate(
        {
          file_ids: settled.ids,
          format: settled.format,
          quality: settled.quality,
          max_resolution: settled.cap,
          strip_metadata: settled.strip,
        },
        signal,
      ),
    enabled: settled.ids.length > 0,
    placeholderData: keepPreviousData,
  });
  // The settings changed but the debounced call has not gone out yet: still "estimating". Compared
  // by value, so a refetch of the files that leaves the ids alone does not flash the spinner.
  const wantedKey = useMemo(() => estimateParamsKey(estimateParams), [estimateParams]);
  const settledKey = useMemo(() => estimateParamsKey(settled), [settled]);
  const pending = wantedKey !== settledKey && estimateIds.length > 0;
  // The numbers on screen still belong to the previous selection or settings.
  const stale = pending || isPlaceholderData;

  // ── List ──────────────────────────────────────────────────────────────────────
  // Only the Savings sort reads the estimate, so the other sorts keep their order across answers.
  const savingsEstimate = sortKey === "savings" ? estimate : undefined;
  const order = useMemo(() => {
    if (!files) return null;
    const ratio = (f: ImageFile) => groupRatio(savingsEstimate, f.extension) ?? 2;
    const list = [...files].sort((a, b) => {
      switch (sortKey) {
        case "filename":
          return a.filename.localeCompare(b.filename, undefined, { numeric: true });
        case "size":
          return a.size - b.size;
        case "pixels":
          return pixels(a) - pixels(b);
        case "savings":
          return ratio(b) - ratio(a);
      }
    });
    return new Map(applySortDir(list, sortDir as SortDir).map((f, i) => [f.id, i]));
  }, [files, sortKey, sortDir, savingsEstimate]);
  // A search only filters; it reuses the order map instead of sorting every file again.
  const sorted = useMemo(
    () =>
      visible && order ? visible.slice().sort((a, b) => order.get(a.id)! - order.get(b.id)!) : null,
    [visible, order],
  );
  const orderedIds = useMemo(() => (sorted ?? []).map((f) => f.id), [sorted]);
  useSelectionOrder(setOrder, orderedIds);

  const selectedBytes = sumSizeOf(selectedFiles, selected);
  const libraryBytes = useMemo(() => (files ?? []).reduce((s, f) => s + f.size, 0), [files]);
  const totals = useMemo(
    () => aggregateEstimate(files ?? [], estimate ?? null, new Set(selectedFiles.map((f) => f.id))),
    [files, estimate, selectedFiles],
  );
  const sampleCount = estimate ? estimate.samples.length : null;

  const convertedCount = countConverted(selectedFiles, format);
  const targetLabel = format === "same" ? "JPEG" : FORMAT_LABEL[format];
  const toJpeg = format === "same" || format === "jpeg";

  // ── Smart select ──────────────────────────────────────────────────────────────
  const smartOptions: SmartSelectOption[] = useMemo(() => {
    const all = sorted ?? [];
    const set = (id: string, label: string, hint: string, pick: (f: ImageFile) => boolean) => {
      const picked = all.filter(pick);
      const ratios = picked.map((f) => groupRatio(estimate, f.extension));
      const ids = picked.map((f) => f.id);
      return {
        id,
        label,
        hint,
        count: picked.length,
        bytes: picked.reduce((s, f) => s + f.size, 0),
        estBytes:
          picked.length > 0 && ratios.every((r) => r !== null)
            ? picked.reduce((s, f, i) => s + f.size * (ratios[i] as number), 0)
            : undefined,
        active: ids.length > 0 && ids.length === selected.size && ids.every((i) => selected.has(i)),
        onSelect: () => setSelected(new Set(ids)),
      };
    };
    const capLabel = resolutions.find((r) => r.id === maxResolution)?.label ?? maxResolution;
    const targetGroup = format === "jpeg" ? "jpg" : format;
    return [
      ...(format !== "same"
        ? [
            set(
              "format",
              `not ${FORMAT_LABEL[format]}`,
              `Images not already saved as ${FORMAT_LABEL[format]}`,
              (f) => formatGroup(f.extension) !== targetGroup,
            ),
          ]
        : []),
      ...(maxShortSide != null
        ? [
            set("res", `above ${capLabel}`, `Images larger than ${capLabel}`, (f) => {
              const [w, h] = [f.width ?? 0, f.height ?? 0];
              const [cw, ch] = cappedSize(w, h, maxShortSide);
              return cw !== w || ch !== h;
            }),
          ]
        : []),
      set("big", "over 5 MB", "Images larger than 5 MB", (f) => f.size > BIG_FILE_BYTES),
    ];
  }, [sorted, estimate, selected, setSelected, format, maxShortSide, resolutions, maxResolution]);

  // ── Live Photos ───────────────────────────────────────────────────────────────
  const selectedIds = useMemo(() => selectedFiles.map((f) => f.id), [selectedFiles]);
  // `ready`: every lookup answered. `settled`: none is still pending, though one may have failed.
  const { clips, ready: liveReady, settled: liveSettled } = useLiveClips(selectedIds);
  const livePhotos = selectedFiles.filter((f) => clips[f.id]);
  const keepClipAllowed = livePhotos.every((f) => liveKeepClipAllowed(f.extension, format, strip));
  const needsJpeg = livePhotos.some((f) => !liveKeepClipAllowed(f.extension, format, false));
  const keepClipReason = keepClipAllowed
    ? null
    : strip && needsJpeg
      ? "Keeping the clip is not possible while Strip metadata is on, and it needs a JPEG result because WebP and PNG photos no longer match their clip."
      : strip
        ? "Keeping the clip is not possible while Strip metadata is on, because the photo would no longer match its clip."
        : "Keeping the clip needs a JPEG result. WebP and PNG photos no longer match their clip.";
  // The fallback is saved, not recomputed: once "Keep the clip" had to give way the choice stays on
  // "skip" (and the prompt says so) until the user picks again, even if Strip goes off later.
  const [fellBack, setFellBack] = useState(false);
  useEffect(() => {
    if (livePref === "keep_clip" && !keepClipAllowed) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setLivePref("skip");
      setFellBack(true);
    }
  }, [livePref, keepClipAllowed]);
  const changeLivePref = (v: ImageCompressLivePhotos) => {
    setLivePref(v);
    setFellBack(false);
  };
  // No frame between the change and the effect may show or send "keep clip" as allowed.
  const liveChoice: ImageCompressLivePhotos =
    livePref === "keep_clip" && !keepClipAllowed ? "skip" : livePref;
  // A stale choice never rides along when the lookup answered and no selected image is a Live Photo.
  // After a failed lookup nothing is known, so the choice goes as made and the server decides.
  const sendChoice: ImageCompressLivePhotos =
    liveReady && livePhotos.length === 0 ? "keep_clip" : liveChoice;

  // ── Job ───────────────────────────────────────────────────────────────────────
  const {
    jobId,
    status: jobStatus,
    progress: jobProgress,
    currentFile: jobCurrentFile,
    error: jobError,
    start: startJobPoll,
    resume: resumeJobPoll,
  } = useJobPoll({
    onTerminal: () => {
      void qc.invalidateQueries({ queryKey: qk.images() });
    },
  });
  const { data: allJobs } = useQuery({
    queryKey: qk.jobs(),
    queryFn: () => api.getJobs(100),
    refetchOnMount: "always",
  });
  useEffect(() => {
    if (allJobs) resumeJobPoll(allJobs, (j) => j.type === "image_compress");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allJobs]);

  const start = useMutation({
    mutationFn: () =>
      imageCompressApi.start({
        file_ids: selectedFiles.map((f) => f.id),
        format,
        quality,
        max_resolution: maxShortSide,
        strip_metadata: strip,
        keep_original: keepOriginal,
        live_photos: sendChoice,
      }),
    onSuccess: (res) => {
      setSkipped(res.skipped);
      startJobPoll(res.job_id);
    },
  });

  const handleStart = async () => {
    // Removing the motion without keeping originals deletes the clips for good: the only confirm.
    // Always asked in that case; the lookup only decides whether the wording can carry a count.
    const doomed = livePhotos.filter((f) => !clips[f.id]?.shared).length;
    const description =
      liveReady && doomed > 0
        ? `The motion clip${doomed !== 1 ? "s" : ""} of ${doomed} Live Photo${doomed !== 1 ? "s" : ""} will be permanently deleted.`
        : "Any Live Photo clips beside these will be permanently deleted.";
    if (
      sendChoice === "remove_motion" &&
      !keepOriginal &&
      !(await confirm({
        title: "Delete the motion clips?",
        description,
        confirmText: "Delete and compress",
        destructive: true,
      }))
    )
      return;
    start.mutate();
  };

  const handleCancel = async () => {
    if (jobId == null) return;
    try {
      await api.cancelJob(jobId);
    } catch {
      /* ignore */
    }
  };

  const isRunning = jobStatus === "running" || jobStatus === "pending";
  const isDone = jobStatus === "completed" || jobStatus === "failed" || jobStatus === "cancelled";
  const nameOf = (id: number) => files?.find((f) => f.id === id)?.filename ?? `#${id}`;

  const selSavings = totals.selection;
  const selPct =
    selSavings.sizeIn > 0
      ? Math.round(((selSavings.sizeIn - selSavings.sizeOut) / selSavings.sizeIn) * 100)
      : 0;
  const haveSelEstimate = sampleCount !== null && selSavings.sizeIn > 0;

  return (
    <div className="p-4 md:p-8 space-y-6 md:h-full flex flex-col">
      {viewing && <ImageViewerModal img={viewing} onClose={() => setViewing(null)} />}

      <div className="shrink-0">
        <PageTitle>Compress</PageTitle>
        <p className="text-sm text-muted-foreground mt-1">
          Make images smaller by changing their format, quality or size. Originals go to{" "}
          <code className="font-mono text-xs">_quarantine/</code> when enabled.
        </p>
      </div>

      <ImageCompressPanel
        libraries={libraries}
        libraryId={libraryId}
        onLibraryChange={changeLibrary}
        keepOriginal={keepOriginal}
        onKeepOriginalChange={setKeepOriginal}
        format={format}
        onFormatChange={setFormat}
        quality={quality}
        onQualityChange={setQuality}
        resolutions={resolutions}
        maxResolution={maxResolution}
        onMaxResolutionChange={setMaxResolution}
        strip={strip}
        onStripChange={setStrip}
        loaded={files !== null}
        fileCount={files?.length ?? 0}
        libraryBytes={libraryBytes}
        selectedCount={selectedFiles.length}
        selectedBytes={selectedBytes}
        selection={totals.selection}
        library={totals.library}
        sampleCount={sampleCount}
        budgetExhausted={estimate?.budget_exhausted ?? false}
        estimating={estimating || pending}
        stale={stale}
      />

      {(isRunning || isDone) && jobId != null && (
        <CompressProgress
          isRunning={isRunning}
          isDone={isDone}
          jobStatus={jobStatus}
          jobProgress={jobProgress}
          jobCurrentFile={jobCurrentFile}
          jobError={jobError}
          startError={start.error instanceof Error ? start.error.message : null}
          onCancel={handleCancel}
          labels={COMPRESS_LABELS}
        />
      )}

      {skipped.length > 0 && (
        <div className="max-w-2xl shrink-0 rounded-lg border border-orange-500/30 bg-orange-500/5 px-4 py-3">
          <p className="text-sm font-medium">
            {skipped.length} image{skipped.length !== 1 ? "s were" : " was"} skipped
          </p>
          <ul className="mt-1 space-y-0.5 text-xs text-muted-foreground">
            {skipped.map((s) => (
              <li key={s.id}>
                <span className="font-mono">{nameOf(s.id)}</span> — {s.reason}
              </li>
            ))}
          </ul>
        </div>
      )}

      {loadingFiles && (
        <div className="flex items-center gap-3 text-muted-foreground/60 text-sm">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading images…
        </div>
      )}
      {filesError && <QueryError error={filesError} onRetry={() => void refetchFiles()} />}

      {sorted && !loadingFiles && (
        <div className="flex-1 min-h-0 flex flex-col gap-3">
          <SmartSelect options={smartOptions} />
          <div className="flex items-center gap-3 flex-wrap shrink-0">
            <span className="text-sm text-muted-foreground">
              {sorted.length} image{sorted.length !== 1 ? "s" : ""}
              <span className="hidden text-muted-foreground/50 md:inline"> · drag to select</span>
            </span>
            <button
              onClick={() => selectAll(sorted.map((f) => f.id))}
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
            <ToolbarSearch value={search} onChange={setSearch} placeholder="Search images…" />
            <div className="flex-1" />
            <ViewToggle value={viewMode} onChange={setViewMode} />
            {viewMode === "grid" && <GridSizeControl value={gridSize} onChange={setGridSize} />}
          </div>

          {sorted.length === 0 ? (
            <EmptyState
              icon={search.trim() ? SearchX : ImagesIcon}
              title={search.trim() ? "No images match your search" : "No images in this library"}
            />
          ) : viewMode === "grid" ? (
            <div className="flex-1 min-h-[200px]">
              <PageGrid
                {...marqueeProps}
                items={sorted}
                getKey={(f) => f.id}
                mode="grid"
                itemHeight={180}
                itemAspectRatio={4 / 3}
                itemChromeHeight={48}
                minColumnWidth={gridSize}
                resetKey={`${libraryId}-${sortKey}-${sortDir}-${search}-${gridSize}`}
                renderItem={(f) => {
                  const badge = badgeFor(groupRatio(estimate, f.extension));
                  return (
                    <FileGridCard
                      file={f}
                      selected={selected.has(f.id)}
                      onToggle={() => toggle(f.id)}
                      onPlay={() => setViewing(f)}
                      thumbnail={
                        <ImageThumbnail
                          imageId={f.id}
                          scannedAt={f.scanned_at}
                          alt={f.filename}
                          imgClassName="w-full h-full object-cover"
                        />
                      }
                      badge={
                        badge && (
                          <span
                            data-testid="savings-badge"
                            className={cn(
                              "text-3xs font-semibold px-1.5 py-0.5 rounded bg-black/60 font-mono",
                              TONE_CLASS[badge.tone],
                            )}
                          >
                            {badge.text}
                          </span>
                        )
                      }
                      footer={
                        <div className="flex items-center gap-2 text-3xs text-muted-foreground">
                          <span className="font-mono">{dimsLabel(f)}</span>
                          <span>{formatSize(f.size)}</span>
                        </div>
                      }
                    />
                  );
                }}
              />
            </div>
          ) : (
            <div className="flex-1 min-h-0 flex flex-col border border-border/50 rounded-lg overflow-hidden">
              <FileListHeader className="py-1.5 border-b border-border/30 bg-muted/20">
                <ColHeader
                  label="Filename"
                  sortKey="filename"
                  current={sortKey}
                  dir={sortDir}
                  onSort={toggleSort}
                  className="flex-1"
                />
                <ColHeader
                  label="Dimensions"
                  sortKey="pixels"
                  current={sortKey}
                  dir={sortDir}
                  onSort={toggleSort}
                  className="w-24 justify-end shrink-0"
                />
                <ColHeader
                  label="Current"
                  sortKey="size"
                  current={sortKey}
                  dir={sortDir}
                  onSort={toggleSort}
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
                  onSort={toggleSort}
                  className="w-14 justify-end shrink-0"
                />
              </FileListHeader>
              <div className="flex-1 min-h-[200px]">
                <PageGrid
                  {...marqueeProps}
                  items={sorted}
                  getKey={(f) => f.id}
                  mode="list"
                  itemHeight={50}
                  resetKey={`${libraryId}-${sortKey}-${sortDir}-${search}`}
                  renderItem={(f) => {
                    const ratio = groupRatio(estimate, f.extension);
                    const badge = badgeFor(ratio);
                    return (
                      <FileListRow
                        file={f}
                        selected={selected.has(f.id)}
                        onToggle={() => toggle(f.id)}
                        onPlay={() => setViewing(f)}
                        thumbnail={
                          <ImageThumbnail
                            imageId={f.id}
                            scannedAt={f.scanned_at}
                            alt={f.filename}
                            imgClassName="h-8 w-14 rounded object-cover"
                            iconClassName="h-4 w-4 text-muted-foreground/40"
                          />
                        }
                        columns={
                          // Under the name no header says which size is which.
                          (ratio !== null && "max-md:before:content-['→_']",
                          (
                            <>
                              <span className="text-xs text-muted-foreground/60 shrink-0 w-24 text-right font-mono">
                                {dimsLabel(f)}
                              </span>
                              <span className="text-xs text-muted-foreground/70 shrink-0 w-16 text-right font-mono">
                                {formatSize(f.size)}
                              </span>
                              <span
                                className={cn(
                                  "text-xs shrink-0 w-16 text-right font-mono",
                                  ratio !== null && ratio > 1
                                    ? "text-red-400"
                                    : "text-muted-foreground/70",
                                )}
                              >
                                {ratio !== null ? formatSize(Math.round(f.size * ratio)) : ""}
                              </span>
                              <span
                                className={cn(
                                  "text-xs shrink-0 w-14 text-right font-semibold",
                                  badge ? TONE_CLASS[badge.tone] : "",
                                )}
                              >
                                {badge?.text ?? ""}
                              </span>
                            </>
                          ))
                        }
                      />
                    );
                  }}
                />
              </div>
            </div>
          )}
        </div>
      )}

      <SelectionBar
        count={selectedFiles.length}
        bytes={selectedBytes}
        onClear={selectNone}
        summary={
          <>
            {haveSelEstimate && (
              <span className="flex items-center gap-2 text-sm">
                <span aria-hidden className="text-muted-foreground">
                  →
                </span>
                <span className="tabular-nums">{formatSize(selSavings.sizeOut)}</span>
                <Tip
                  label={`Estimated from ${sampleCount} sample image${sampleCount !== 1 ? "s" : ""}, real size can differ`}
                >
                  <Badge
                    variant="secondary"
                    className={cn(
                      "font-mono text-xs",
                      selPct > 0 && "text-green-400 bg-green-400/10",
                      selPct < 0 && "text-red-400 bg-red-400/10",
                    )}
                  >
                    <TrendingDown className="h-3 w-3 mr-1" />
                    {selPct > 0 ? `-${selPct}%` : selPct < 0 ? `+${Math.abs(selPct)}%` : "0%"}
                  </Badge>
                </Tip>
              </span>
            )}
            {(estimating || pending) && (
              <Loader2
                data-testid="estimate-spinner"
                className="h-3.5 w-3.5 animate-spin text-muted-foreground"
                aria-hidden
              />
            )}
            {convertedCount > 0 && (
              <span className="text-xs text-muted-foreground">
                {convertedCount} of the selected images will be saved as {targetLabel}
                {toJpeg ? " (transparent areas turn white)" : ""}
              </span>
            )}
            {livePhotos.length > 0 && (
              <LivePhotoPrompt
                count={livePhotos.length}
                value={liveChoice}
                onChange={changeLivePref}
                keepClipDisabledReason={keepClipReason}
                fellBack={fellBack}
              />
            )}
          </>
        }
      >
        <Button
          size="sm"
          onClick={() => void handleStart()}
          disabled={isRunning || start.isPending || selectedFiles.length === 0 || !liveSettled}
          title={!liveSettled ? "Checking for Live Photos…" : undefined}
        >
          {start.isPending ? (
            <Loader2 className="h-4 w-4 mr-2 animate-spin" />
          ) : (
            <Zap className="h-4 w-4 mr-2" />
          )}
          Compress
        </Button>
      </SelectionBar>

      {libraries.length === 0 && !loadingFiles && <NoLibrariesState kind="image" />}
    </div>
  );
}
