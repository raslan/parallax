import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Images as ImagesIcon, Loader2, SearchX, Sparkles } from "lucide-react";
import { api, qk, upscaleApi } from "@/lib/api";
import { useJobPoll } from "@/hooks/useJobPoll";
import { useGridSize } from "@/hooks/useGridSize";
import { useImageBrowse } from "@/hooks/useImageBrowse";
import { useLiveCatalogue } from "@/hooks/useLiveCatalogue";
import { useScrollParent } from "@/hooks/useScrollParent";
import { useDropHiddenPicks, useSelection, useSelectionOrder } from "@/hooks/useSelection";
import { useSort } from "@/hooks/useSort";
import type { ImageFile } from "@/types/image";
import type {
  UpscaleResizeMode,
  UpscaleScale,
  UpscaleSkipped,
  UpscaleTierId,
} from "@/types/upscale";
import { EmptyState } from "@/components/EmptyState";
import { GridSkeleton } from "@/components/Skeletons";
import { ScanMissingBar } from "@/components/browse/ScanMissingBar";
import { ShellBody } from "@/components/browse/ShellBody";
import { ImageFileBrowser } from "@/components/images/ImageFileBrowser";
import { useConfirm } from "@/hooks/useConfirm";
import { useLiveClips } from "@/hooks/useLiveClips";
import { countGoingClips, liveClipDeletedNote, liveClipNote } from "@/lib/liveClips";
import { RadioToggle } from "@/components/RadioToggle";
import { ImageViewerModal } from "@/components/ImageViewerModal";
import { SelectionBar, SelectionResultLead } from "@/components/SelectionBar";
import { SkippedImages } from "@/components/SkippedImages";
import { SmartSelect, type SmartSelectOption } from "@/components/SmartSelect";
import { CompressProgress } from "@/components/compress/CompressProgress";
import { UpscalePanel } from "@/components/image-upscale/UpscalePanel";
import type { SortDir } from "@/components/FileSelectGrid";
import { applySortDir } from "@/lib/fileGrid";
import { imageFields } from "@/lib/imageFields";
import { Button } from "@/components/ui/button";
import { describeSelection, sumSizeOf } from "@/lib/format";
import { countConvertedToJpeg } from "@/lib/imageFormats";
import { exceedsCap, outputDims } from "@/lib/upscale";
import { PageTitle } from "@/components/PageTitle";

type SortKey = "filename" | "size" | "pixels";

const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: "filename", label: "Name" },
  { value: "pixels", label: "Dimensions" },
  { value: "size", label: "Size" },
];

const UPSCALE_LABELS = {
  done: "Upscale complete",
  failed: "Upscale failed",
  running: (file: string) => `Upscaling: ${file}`,
};

const pixels = (f: ImageFile) => (f.width ?? 0) * (f.height ?? 0);

function sortImages(files: ImageFile[], key: SortKey, dir: SortDir): ImageFile[] {
  const sorted = [...files].sort((a, b) => {
    switch (key) {
      case "filename":
        return a.filename.localeCompare(b.filename, undefined, { numeric: true });
      case "size":
        return a.size - b.size;
      case "pixels":
        return pixels(a) - pixels(b);
    }
  });
  return applySortDir(sorted, dir);
}

export function ImageUpscale() {
  const qc = useQueryClient();
  const [tier, setTier] = useState<UpscaleTierId>("fast");
  const [scale, setScale] = useState<UpscaleScale>(4);
  const [resizeMode, setResizeMode] = useState<UpscaleResizeMode>("size");
  const [prescale, setPrescale] = useState(50);
  const [forceCpu, setForceCpu] = useState(false);
  const [originals, setOriginals] = useState<"keep" | "quarantine" | "overwrite">("keep");
  const replace = originals !== "keep";
  const keepOriginal = originals !== "overwrite";
  const confirm = useConfirm();

  const { selected, setSelected, toggle, selectAll, selectNone, setOrder, marqueeProps } =
    useSelection<number>();
  const { sortKey, setSortKey, sortDir, setSortDir } = useSort<SortKey>("filename");
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [gridSize, setGridSize] = useGridSize(200);
  const [search, setSearch] = useState("");
  const [viewing, setViewing] = useState<ImageFile | null>(null);
  // Kept with the library it came from, so another library's page does not show it.
  const [skipped, setSkipped] = useState<{ library: number | null; list: UpscaleSkipped[] }>({
    library: null,
    list: [],
  });
  const [scroller, pageRef] = useScrollParent();
  const { shell, view, files, matching, libraryId, builder, error, scanBar } = useImageBrowse(
    "image-upscale",
    search,
  );
  useLiveCatalogue("image", libraryId);

  const { data: tierData } = useQuery({
    queryKey: qk.upscaleTiers(),
    queryFn: () => upscaleApi.tiers(),
    staleTime: Infinity,
  });
  const tiers = tierData?.tiers ?? [];
  const gpuAvailable = tierData?.gpu_available ?? false;

  const filteredFiles = useMemo(
    () => (matching ? sortImages(matching, sortKey, sortDir) : null),
    [matching, sortKey, sortDir],
  );
  const orderedIds = useMemo(() => (filteredFiles ?? []).map((f) => f.id), [filteredFiles]);
  useSelectionOrder(setOrder, orderedIds);
  useDropHiddenPicks(setSelected, orderedIds);

  const selectedFiles = useMemo(
    () => (filteredFiles ?? []).filter((f) => selected.has(f.id)),
    [filteredFiles, selected],
  );
  const selectedBytes = sumSizeOf(selectedFiles, selected);
  const convertedCount = countConvertedToJpeg(selectedFiles);
  // `ready`: every lookup answered. `settled`: none is still pending, though one may have failed.
  const {
    clips: liveClips,
    ready: liveReady,
    settled: liveSettled,
  } = useLiveClips(selectedFiles.map((f) => f.id));
  const goingClips = liveReady
    ? countGoingClips(
        selectedFiles.map((f) => f.id),
        liveClips,
      )
    : 0;

  const smartOptions: SmartSelectOption[] = useMemo(() => {
    const all = filteredFiles ?? [];
    const set = (id: string, label: string, hint: string, picked: ImageFile[]) => {
      const ids = picked.map((f) => f.id);
      return {
        id,
        label,
        hint,
        count: ids.length,
        bytes: picked.reduce((s, f) => s + f.size, 0),
        active: ids.length > 0 && ids.length === selected.size && ids.every((i) => selected.has(i)),
        onSelect: () => setSelected(new Set(ids)),
      };
    };
    const below = (cap: number, label: string) =>
      set(
        label,
        `smaller than ${label}`,
        `Images whose short side is under ${cap} pixels`,
        all.filter((f) => f.width && f.height && Math.min(f.width, f.height) < cap),
      );
    return [
      { ...set("all", "shown", "Every image shown", all), heading: "Select all" },
      below(720, "720p"),
      below(1080, "1080p"),
      below(2160, "4K"),
    ];
  }, [filteredFiles, selected, setSelected]);

  // The largest selected image decides the "→ W×H" line and the 150 MP guard.
  const largest = useMemo(
    () =>
      selectedFiles.reduce<ImageFile | null>(
        (best, f) => (f.width && f.height && (!best || pixels(f) > pixels(best)) ? f : best),
        null,
      ),
    [selectedFiles],
  );
  const sampleDims = largest ? { w: largest.width as number, h: largest.height as number } : null;
  // Pre-scaling always runs the model at its own native scale; output size picks the scale.
  const native = (tiers.find((t) => t.id === tier)?.scale ?? 2) as UpscaleScale;
  const prescaling = resizeMode === "prescale";
  const effScale = prescaling ? native : scale;
  const effPrescale = prescaling ? prescale : 100;
  const overCap = sampleDims
    ? exceedsCap(sampleDims.w, sampleDims.h, effScale, effPrescale)
    : false;
  const out = sampleDims ? outputDims(sampleDims.w, sampleDims.h, effScale, effPrescale) : null;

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
    if (allJobs) resumeJobPoll(allJobs, (j) => j.type === "image_upscale");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allJobs]);

  const start = useMutation({
    mutationFn: () =>
      upscaleApi.start({
        file_ids: selectedFiles.map((f) => f.id),
        tier,
        scale: effScale,
        prescale: effPrescale,
        replace,
        keep_original: keepOriginal,
        force_cpu: forceCpu,
      }),
    onSuccess: (res) => {
      setSkipped({ library: libraryId, list: res.skipped });
      startJobPoll(res.job_id);
    },
  });

  const handleStart = async () => {
    // Replacing without keeping the original overwrites it for good, so ask first.
    if (
      replace &&
      !keepOriginal &&
      !(await confirm({
        title: "Replace originals?",
        description: `${describeSelection(selectedFiles.length, "image", selectedBytes)} will be permanently overwritten by the upscaled copies.${
          convertedCount > 0
            ? ` ${convertedCount} of them (HEIC, HEIF or AVIF) will be deleted and replaced by a JPEG named after it.`
            : ""
        }${
          liveReady
            ? goingClips > 0
              ? ` ${liveClipDeletedNote(goingClips)}`
              : ""
            : " Any Live Photo clips beside these are deleted with them."
        } Choose "Replace" instead to move them to quarantine.`,
        confirmText: "Replace",
        destructive: true,
      }))
    )
      return;
    // Replace (quarantine) moves each Live Photo's clip along with it, so say so.
    if (
      replace &&
      keepOriginal &&
      goingClips > 0 &&
      !(await confirm({
        title: "Replace and quarantine clips too?",
        description: `${liveClipNote(goingClips)} They go to _quarantine/ with their photos and can be restored.`,
        confirmText: "Replace",
        destructive: false,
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

  return (
    <div ref={pageRef} className="p-4 md:p-8 space-y-6">
      {viewing && <ImageViewerModal img={viewing} onClose={() => setViewing(null)} />}

      <div>
        <PageTitle>Upscale</PageTitle>
        <p className="text-sm text-muted-foreground mt-1">
          Make bigger copies of your images. Each copy is saved next to its original, which is never
          changed.
        </p>
      </div>

      <div className="space-y-3">
        <div className="flex min-w-0 flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <span className="shrink-0 text-sm text-muted-foreground">Originals</span>
            <RadioToggle
              value={originals}
              onChange={setOriginals}
              options={[
                { id: "keep", label: "Keep both" },
                { id: "quarantine", label: "Replace" },
                { id: "overwrite", label: "Overwrite" },
              ]}
            />
          </div>
          <span className="text-2xs leading-tight text-muted-foreground/60">
            {originals === "keep" &&
              "The upscaled copy is saved next to each original, which is not changed"}
            {originals === "quarantine" &&
              "The copy takes the original's place; the original goes to _quarantine/ and can be restored"}
            {originals === "overwrite" &&
              "The copy takes the original's place; the original is permanently deleted"}
          </span>
        </div>
        <UpscalePanel
          tiers={tiers}
          tier={tier}
          scale={scale}
          resizeMode={resizeMode}
          prescale={prescale}
          forceCpu={forceCpu}
          gpuAvailable={gpuAvailable}
          sampleDims={sampleDims}
          onTierChange={setTier}
          onScaleChange={setScale}
          onResizeModeChange={setResizeMode}
          onPrescaleChange={setPrescale}
          onForceCpuChange={setForceCpu}
        />
      </div>

      {(isRunning || isDone) && jobId != null && (
        <CompressProgress
          isRunning={isRunning}
          isDone={isDone}
          jobStatus={jobStatus}
          jobProgress={jobProgress}
          jobCurrentFile={jobCurrentFile}
          jobError={jobError}
          startError={null}
          onCancel={handleCancel}
          labels={UPSCALE_LABELS}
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
        {!view || !filteredFiles ? (
          <GridSkeleton />
        ) : filteredFiles.length === 0 ? (
          <EmptyState
            icon={view.files.length > 0 ? SearchX : ImagesIcon}
            title="No files found"
            description={
              view.files.length > 0 ? "No files match your filters." : "No files in this folder."
            }
            size="sm"
          />
        ) : (
          <div className="space-y-3">
            <SmartSelect options={smartOptions} />
            <ImageFileBrowser
              items={filteredFiles}
              viewMode={viewMode}
              cardSize={gridSize}
              scrollElement={scroller}
              selected={selected}
              onToggle={toggle}
              onOpen={setViewing}
              marquee={marqueeProps}
            />
          </div>
        )}
      </ShellBody>

      <SelectionBar
        count={selectedFiles.length}
        bytes={selectedBytes}
        onClear={selectNone}
        summary={
          <>
            {overCap ? (
              <span className="text-sm text-orange-400">Too large — pick a smaller size</span>
            ) : out ? (
              <span className="flex items-center gap-2 text-sm">
                <SelectionResultLead />
                <span className="tabular-nums">
                  {out.w}×{out.h}
                </span>
              </span>
            ) : null}
            {convertedCount > 0 && (
              <span className="text-xs text-muted-foreground">
                {convertedCount} of the selected images will be saved as JPEG (transparent areas
                turn white)
              </span>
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
          disabled={isRunning || start.isPending || overCap || tiers.length === 0 || !liveSettled}
        >
          {start.isPending ? (
            <Loader2 className="h-4 w-4 mr-2 animate-spin" />
          ) : (
            <Sparkles className="h-4 w-4 mr-2" />
          )}
          Upscale {selectedFiles.length}
        </Button>
      </SelectionBar>
    </div>
  );
}
