import { useEffect, useMemo, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Images as ImagesIcon, Loader2, SearchX, TrendingDown, Zap } from "lucide-react";
import { api, compressApi, imageCompressApi, qk } from "@/lib/api";
import { getErrorMessage } from "@/lib/api/client";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { useJobPoll } from "@/hooks/useJobPoll";
import { useLiveClips } from "@/hooks/useLiveClips";
import { useGridSize } from "@/hooks/useGridSize";
import { useImageBrowse } from "@/hooks/useImageBrowse";
import { useLiveCatalogue } from "@/hooks/useLiveCatalogue";
import { useScrollParent } from "@/hooks/useScrollParent";
import { useDropHiddenPicks, useSelection, useSelectionOrder } from "@/hooks/useSelection";
import { useSort } from "@/hooks/useSort";
import type { ImageFile } from "@/types/image";
import type {
  ImageCompressEstimateResponse,
  ImageCompressFormat,
  ImageCompressLivePhotos,
} from "@/types/imageCompress";
import { EmptyState } from "@/components/EmptyState";
import { useConfirm } from "@/hooks/useConfirm";
import { GridSkeleton } from "@/components/Skeletons";
import { ScanMissingBar } from "@/components/browse/ScanMissingBar";
import { ShellBody } from "@/components/browse/ShellBody";
import { ImageFileBrowser } from "@/components/images/ImageFileBrowser";
import { ImageViewerModal } from "@/components/ImageViewerModal";
import { SelectionBar, SelectionResultLead } from "@/components/SelectionBar";
import { SmartSelect, type SmartSelectOption } from "@/components/SmartSelect";
import { TapHint } from "@/components/TapHint";
import { SkippedImages } from "@/components/SkippedImages";
import { CompressProgress } from "@/components/compress/CompressProgress";
import { ImageCompressPanel } from "@/components/image-compress/ImageCompressPanel";
import { LivePhotoPrompt, LivePhotoSheet } from "@/components/image-compress/LivePhotoPrompt";
import { useIsDesktop } from "@/hooks/useIsDesktop";
import { ColHeader, FileListHeader, type SortDir } from "@/components/FileSelectGrid";
import { applySortDir } from "@/lib/fileGrid";
import { imageFields } from "@/lib/imageFields";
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

const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: "filename", label: "Name" },
  { value: "pixels", label: "Dimensions" },
  { value: "size", label: "Size" },
  { value: "savings", label: "Savings" },
];

/** How many of the images in view are sent for the "if all selected" estimate. */
const VIEW_SAMPLE_IDS = 200;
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
  // The prompt sits in the selection bar on desktop; a phone's bar opens it in a sheet.
  const isDesktop = useIsDesktop();
  const LiveChoice = isDesktop ? LivePhotoPrompt : LivePhotoSheet;
  const [format, setFormat] = useState<ImageCompressFormat>("same");
  const [quality, setQuality] = useState(80);
  const [maxResolution, setMaxResolution] = useState("original");
  const [strip, setStrip] = useState(false);
  const [keepOriginal, setKeepOriginal] = useState(true);
  const [livePref, setLivePref] = useState<ImageCompressLivePhotos>("keep_clip");
  // Kept with the library it came from, so another library's page does not show it.
  const [skipped, setSkipped] = useState<{
    library: number | null;
    list: { id: number; reason: string }[];
  }>({ library: null, list: [] });

  const { selected, setSelected, toggle, selectAll, selectNone, setOrder, marqueeProps } =
    useSelection<number>();
  const { sortKey, setSortKey, sortDir, setSortDir, toggleSort } = useSort<SortKey>("filename");
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [gridSize, setGridSize] = useGridSize(200);
  const [search, setSearch] = useState("");
  const [viewing, setViewing] = useState<ImageFile | null>(null);
  const [scroller, pageRef] = useScrollParent();
  const { shell, view, files, matching, libraryId, builder, error, scanBar } = useImageBrowse(
    "image-compress",
    search,
  );
  useLiveCatalogue("image", libraryId);

  const { data: resolutions = [] } = useQuery({
    queryKey: qk.compressResolutions(),
    queryFn: () => compressApi.resolutions(),
  });
  const maxShortSide = resolutions.find((r) => r.id === maxResolution)?.max_short_side ?? null;

  // ── Savings estimate: a debounced sample encode on the server ─────────────────
  // Everything the dock shows and the job starts on is in view: folder, scope and filters.
  const selectedFiles = useMemo(
    () => (matching ?? []).filter((f) => selected.has(f.id)),
    [matching, selected],
  );
  const estimateIds = useMemo(() => {
    if (!matching) return [];
    return selectedFiles.length > 0
      ? selectedFiles.map((f) => f.id)
      : spread(
          matching.map((f) => f.id),
          VIEW_SAMPLE_IDS,
        );
  }, [matching, selectedFiles]);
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
  const sorted = useMemo(() => {
    if (!matching) return null;
    const ratio = (f: ImageFile) => groupRatio(savingsEstimate, f.extension) ?? 2;
    const list = [...matching].sort((a, b) => {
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
    return applySortDir(list, sortDir as SortDir);
  }, [matching, sortKey, sortDir, savingsEstimate]);
  const orderedIds = useMemo(() => (sorted ?? []).map((f) => f.id), [sorted]);
  useSelectionOrder(setOrder, orderedIds);
  useDropHiddenPicks(setSelected, orderedIds);

  const selectedBytes = sumSizeOf(selectedFiles, selected);
  const viewBytes = useMemo(() => (matching ?? []).reduce((s, f) => s + f.size, 0), [matching]);
  const totals = useMemo(
    () =>
      aggregateEstimate(matching ?? [], estimate ?? null, new Set(selectedFiles.map((f) => f.id))),
    [matching, estimate, selectedFiles],
  );
  const sampleCount = estimate ? estimate.samples.length : null;

  const convertedCount = countConverted(selectedFiles, format);
  const targetLabel = format === "same" ? "JPEG" : FORMAT_LABEL[format];
  const toJpeg = format === "same" || format === "jpeg";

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
      void qc.invalidateQueries({ queryKey: ["catalogue"] });
      void qc.invalidateQueries({ queryKey: qk.images() });
      void qc.invalidateQueries({ queryKey: qk.imageLibraries() });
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
      setSkipped({ library: libraryId, list: res.skipped });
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

  const savingsBadge = (f: ImageFile) => {
    const badge = badgeFor(groupRatio(estimate, f.extension));
    return (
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
    );
  };

  const estimateColumns = (f: ImageFile) => {
    const ratio = groupRatio(estimate, f.extension);
    const badge = badgeFor(ratio);
    return (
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
            ratio !== null && "stacked:before:content-['→_']",
            ratio !== null && ratio > 1 ? "text-red-400" : "text-muted-foreground/70",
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
    );
  };

  const sortHeader = (label: string, key: SortKey, className: string) => (
    <ColHeader
      label={label}
      sortKey={key}
      current={sortKey}
      dir={sortDir}
      onSort={toggleSort}
      className={className}
    />
  );
  const listHeader = (
    <FileListHeader className="py-1.5 border-b border-border/30 bg-muted/20">
      {sortHeader("Filename", "filename", "flex-1")}
      {sortHeader("Dimensions", "pixels", "w-24 justify-end shrink-0")}
      {sortHeader("Current", "size", "w-16 justify-end shrink-0")}
      <span className="w-16 text-right shrink-0 text-3xs uppercase tracking-wider text-muted-foreground/40">
        Estimated
      </span>
      {sortHeader("Savings", "savings", "w-14 justify-end shrink-0")}
    </FileListHeader>
  );

  const selSavings = totals.selection;
  const selPct =
    selSavings.sizeIn > 0
      ? Math.round(((selSavings.sizeIn - selSavings.sizeOut) / selSavings.sizeIn) * 100)
      : 0;
  const haveSelEstimate = sampleCount !== null && selSavings.sizeIn > 0;

  return (
    <div ref={pageRef} className="p-4 md:p-8 space-y-6">
      {viewing && <ImageViewerModal img={viewing} onClose={() => setViewing(null)} />}

      <div>
        <PageTitle>Compress</PageTitle>
        <p className="text-sm text-muted-foreground mt-1">
          Make images smaller by changing their format, quality or size. Originals go to{" "}
          <code className="font-mono text-xs">_quarantine/</code> when enabled.
        </p>
      </div>

      <ImageCompressPanel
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
        loaded={matching !== undefined}
        fileCount={matching?.length ?? 0}
        viewBytes={viewBytes}
        selectedCount={selectedFiles.length}
        selectedBytes={selectedBytes}
        selection={totals.selection}
        view={totals.library}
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
          startError={start.error ? getErrorMessage(start.error) : null}
          onCancel={handleCancel}
          labels={COMPRESS_LABELS}
        />
      )}

      {skipped.library === libraryId && skipped.list.length > 0 && (
        <SkippedImages skipped={skipped.list} files={files ?? []} />
      )}

      <ShellBody
        shell={shell}
        scroller={scroller}
        icon={ImagesIcon}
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
        registry={imageFields}
        builder={builder}
        error={error}
      >
        {scanBar && <ScanMissingBar {...scanBar} />}
        {!view || !sorted ? (
          <GridSkeleton />
        ) : (
          <div className="space-y-3">
            <SmartSelect options={smartOptions} />
            {sorted.length === 0 ? (
              <EmptyState
                icon={view.files.length > 0 ? SearchX : ImagesIcon}
                title="No files found"
                description={
                  view.files.length > 0
                    ? "No files match your filters."
                    : "No files in this folder."
                }
                size="sm"
              />
            ) : (
              <ImageFileBrowser
                items={sorted}
                viewMode={viewMode}
                cardSize={gridSize}
                scrollElement={scroller}
                selected={selected}
                onToggle={toggle}
                onOpen={setViewing}
                marquee={marqueeProps}
                cardBadge={savingsBadge}
                listHeader={listHeader}
                columns={estimateColumns}
              />
            )}
          </div>
        )}
      </ShellBody>

      <SelectionBar
        count={selectedFiles.length}
        bytes={selectedBytes}
        onClear={selectNone}
        summary={
          <>
            {/* One item of the bar, so the spinner never takes a line away from its figures. */}
            <span className="flex items-center gap-3 empty:hidden">
              {haveSelEstimate && (
                <span className="flex items-center gap-2 text-sm">
                  <SelectionResultLead />
                  <span className="tabular-nums">{formatSize(selSavings.sizeOut)}</span>
                  <TapHint
                    content={`Estimated from ${sampleCount} sample image${sampleCount !== 1 ? "s" : ""}, real size can differ`}
                    tooltip
                  >
                    <Badge
                      variant="secondary"
                      className={cn(
                        "touch-target font-mono text-xs",
                        selPct > 0 && "text-green-400 bg-green-400/10",
                        selPct < 0 && "text-red-400 bg-red-400/10",
                      )}
                    >
                      <TrendingDown className="h-3 w-3 mr-1" />
                      {selPct > 0 ? `-${selPct}%` : selPct < 0 ? `+${Math.abs(selPct)}%` : "0%"}
                    </Badge>
                  </TapHint>
                </span>
              )}
              {(estimating || pending) && (
                <span className="flex items-center gap-2 text-sm">
                  {!isDesktop && !haveSelEstimate && <SelectionResultLead />}
                  <Loader2
                    data-testid="estimate-spinner"
                    className="h-3.5 w-3.5 animate-spin text-muted-foreground"
                    aria-hidden
                  />
                </span>
              )}
            </span>
            {convertedCount > 0 && (
              <span className="text-xs text-muted-foreground">
                {convertedCount} of the selected images will be saved as {targetLabel}
                {toJpeg ? " (transparent areas turn white)" : ""}
              </span>
            )}
            {livePhotos.length > 0 && (
              <LiveChoice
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
          variant="outline"
          size="sm"
          disabled={selectedFiles.length === orderedIds.length}
          onClick={() => selectAll(orderedIds)}
        >
          Select all
        </Button>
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
    </div>
  );
}
