import { useEffect, useMemo, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Images as ImagesIcon, Loader2, SearchX, Zap } from "lucide-react";
import { ActionRow } from "@/components/ActionRow";
import { ScanMissingBar } from "@/components/browse/ScanMissingBar";
import { ShellBody } from "@/components/browse/ShellBody";
import { DrawerPage } from "@/components/drawer/DrawerPage";
import { EmptyState } from "@/components/EmptyState";
import { ColHeader, FileListHeader } from "@/components/FileSelectGrid";
import { ImageCompressOptions } from "@/components/image-compress/ImageCompressOptions";
import {
  ImageCompressTotals,
  ImageSelectionEstimate,
} from "@/components/image-compress/ImageCompressTotals";
import { LivePhotoDialog } from "@/components/image-compress/LivePhotoDialog";
import { SkippedNote } from "@/components/image-compress/SkippedNote";
import { ImageFileBrowser } from "@/components/images/ImageFileBrowser";
import { ConvertedHint } from "@/components/images/ConvertedHint";
import { ImageViewerModal } from "@/components/ImageViewerModal";
import { PageJobNotes } from "@/components/jobs/PageJobNotes";
import { PageTitle } from "@/components/PageTitle";
import { GridSkeleton } from "@/components/Skeletons";
import type { SmartSelectOption } from "@/components/SmartSelect";
import { SmartSelectDialog } from "@/components/SmartSelectDialog";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useBusyIds } from "@/hooks/useBusyIds";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { useDrawer } from "@/hooks/useDrawer";
import { useGridSize } from "@/hooks/useGridSize";
import { useImageBrowse } from "@/hooks/useImageBrowse";
import { useImageCompressSettings } from "@/hooks/useImageCompressSettings";
import { useLiveCatalogue } from "@/hooks/useLiveCatalogue";
import { useLiveClips } from "@/hooks/useLiveClips";
import { usePageJobs } from "@/hooks/usePageJobs";
import { useRefreshAfterJob } from "@/hooks/useRefreshAfterJob";
import { useScrollParent } from "@/hooks/useScrollParent";
import { useDropHiddenPicks, useSelection, useSelectionOrder } from "@/hooks/useSelection";
import { useSelectMode } from "@/hooks/useSelectMode";
import { useShellSort } from "@/hooks/useSort";
import { useUndoJobFile } from "@/hooks/useUndoJobFile";
import { imageCompressApi, qk } from "@/lib/api";
import { sortByValue } from "@/lib/fileRows";
import { IMAGE_SORTS, type FileSort, type SortOption } from "@/lib/fileSort";
import { formatSize, sumSizeOf } from "@/lib/format";
import {
  aggregateEstimate,
  cappedSize,
  countConverted,
  FORMAT_LABEL,
  formatGroup,
  liveKeepClipAllowed,
} from "@/lib/imageCompress";
import { imageFields } from "@/lib/imageFields";
import { imageSortValue } from "@/lib/imageRows";
import { cn } from "@/lib/utils";
import type { ImageFile } from "@/types/image";
import type {
  ImageCompressEstimateResponse,
  ImageCompressFormat,
  ImageCompressLivePhotos,
} from "@/types/imageCompress";

type SortKey = FileSort | "savings";

const SORTS: SortOption<SortKey>[] = [...IMAGE_SORTS, { value: "savings", label: "Savings" }];

/** How many of the images in view are sent for the "if all selected" estimate. */
const VIEW_SAMPLE_IDS = 200;
const BIG_FILE_BYTES = 5 * 1024 * 1024;
const ESTIMATE_DEBOUNCE_MS = 400;

const OPEN_SECTIONS = ["format", "quality"];
const READ_AGAIN = [qk.images(), qk.imageLibraries()];

function startLabel(count: number, queued: boolean): string {
  if (count === 0) return "Compress";
  const n = count.toLocaleString();
  return queued ? `Add ${n} to queue` : `Compress ${n} image${count === 1 ? "" : "s"}`;
}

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
  flat: "text-muted-foreground",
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
  const settings = useImageCompressSettings();
  const { format, quality, maxShortSide, strip, keepOriginal, resolutions, maxResolution } =
    settings;
  const drawer = useDrawer("image-compress", OPEN_SECTIONS);
  const [livePref, setLivePref] = useState<ImageCompressLivePhotos>("keep_clip");
  const [livePrompt, setLivePrompt] = useState(false);
  const [smartOpen, setSmartOpen] = useState(false);
  // Kept with the library it came from, so another library's page does not show it.
  const [skipped, setSkipped] = useState<{
    library: number | null;
    list: { id: number; reason: string }[];
  }>({ library: null, list: [] });

  const selection = useSelection<number>();
  const { selected, setSelected, selectNone, setOrder } = selection;
  const sort = useShellSort("image", SORTS);
  const { sortKey, sortDir } = sort;
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [gridSize, setGridSize] = useGridSize(200);
  const [viewing, setViewing] = useState<ImageFile | null>(null);
  const [scroller, pageRef] = useScrollParent();
  const { shell, view, files, matching, libraryId, builder, error, search, setSearch, scanBar } =
    useImageBrowse();
  useLiveCatalogue("image", libraryId);
  useRefreshAfterJob("image_compress", READ_AGAIN);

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
    const saved = (f: ImageFile) => {
      const ratio = groupRatio(savingsEstimate, f.extension);
      return ratio === null ? null : 1 - ratio;
    };
    return sortByValue(
      matching,
      (f) => (sortKey === "savings" ? saved(f) : imageSortValue(f, sortKey)),
      sortDir,
    );
  }, [matching, sortKey, sortDir, savingsEstimate]);
  const orderedIds = useMemo(() => (sorted ?? []).map((f) => f.id), [sorted]);
  useSelectionOrder(setOrder, orderedIds);
  useDropHiddenPicks(setSelected, orderedIds);
  const jobs = usePageJobs("image_compress");
  const busy = useBusyIds("image");
  const mode = useSelectMode(selection, { busy });
  const free = useMemo(() => (sorted ?? []).filter((f) => !busy.has(f.id)), [sorted, busy]);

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

  const smartSets = useMemo(() => {
    const set = (id: string, label: string, hint: string, pick: (f: ImageFile) => boolean) => {
      const picked = free.filter(pick);
      const ratios = picked.map((f) => groupRatio(estimate, f.extension));
      const ids = picked.map((f) => f.id);
      return {
        id,
        label,
        hint,
        ids,
        count: picked.length,
        bytes: picked.reduce((s, f) => s + f.size, 0),
        estBytes:
          picked.length > 0 && ratios.every((r) => r !== null)
            ? picked.reduce((s, f, i) => s + f.size * (ratios[i] as number), 0)
            : undefined,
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
  }, [free, estimate, format, maxShortSide, resolutions, maxResolution]);
  const smartOptions: SmartSelectOption[] = smartSets.map(({ ids, ...s }) => ({
    ...s,
    active: ids.length > 0 && ids.length === selected.size && ids.every((i) => selected.has(i)),
    onSelect: () => mode.pick(ids),
  }));
  // A condition's size after is said only when every group in view has an estimate.
  const allEstimated = free.every((f) => groupRatio(estimate, f.extension) !== null);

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
  // After a failed lookup nothing is known, so the choice goes as made and the server decides,
  // except that taking clips away is never sent unasked: it falls back to skipping Live Photos.
  const unaskedRemoval = !liveReady && liveChoice === "remove_motion";
  const sendChoice: ImageCompressLivePhotos =
    liveReady && livePhotos.length === 0 ? "keep_clip" : unaskedRemoval ? "skip" : liveChoice;

  const undo = useUndoJobFile("image");
  const start = async (liveChoice: ImageCompressLivePhotos) => {
    if (selectedFiles.length === 0) return;
    const queued = await jobs.queue(async () => {
      const res = await imageCompressApi.start({
        file_ids: selectedFiles.map((f) => f.id),
        format,
        quality,
        max_resolution: maxShortSide,
        strip_metadata: strip,
        keep_original: keepOriginal,
        live_photos: liveChoice,
      });
      setSkipped({ library: libraryId, list: res.skipped });
      return res;
    });
    if (queued) mode.stop();
  };

  // With Live Photos selected, Compress first asks what happens to their clips, in one dialog that
  // also carries the only warning (removing the motion without keeping originals deletes the clips).
  const handleStart = () => {
    if (liveReady && livePhotos.length > 0) setLivePrompt(true);
    else void start(sendChoice);
  };
  const doomed = livePhotos.filter((f) => !clips[f.id]?.shared).length;
  const deleteNote = keepOriginal
    ? null
    : `The motion clip${doomed !== 1 ? "s" : ""} of ${doomed} Live Photo${doomed !== 1 ? "s" : ""} will be permanently deleted.`;
  // The selection can change under the open dialog (a file leaves, another tab's job takes it).
  if (livePrompt && liveSettled && (!liveReady || livePhotos.length === 0)) setLivePrompt(false);
  const confirmLive = (choice: ImageCompressLivePhotos) => {
    if (!liveReady) return;
    changeLivePref(choice);
    setLivePrompt(false);
    void start(choice);
  };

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

  const estimateCells = (f: ImageFile) => {
    const ratio = groupRatio(estimate, f.extension);
    const badge = badgeFor(ratio);
    return (
      <>
        <span
          className={cn(
            "text-xs shrink-0 w-16 text-right font-mono",
            ratio !== null && "stacked:before:content-['→_']",
            ratio !== null && ratio > 1 ? "text-red-400" : "text-muted-foreground",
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
  const fileCells = (f: ImageFile) => (
    <>
      <span className="text-xs text-muted-foreground shrink-0 w-24 text-right font-mono">
        {dimsLabel(f)}
      </span>
      <span className="text-xs text-muted-foreground shrink-0 w-16 text-right font-mono">
        {formatSize(f.size)}
      </span>
    </>
  );

  const sortHeader = (label: string, key: SortKey, className: string) => (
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
      {sortHeader("Resolution", "resolution", "w-24 justify-end shrink-0")}
      {sortHeader("Current", "size", "w-16 justify-end shrink-0")}
      <span className="w-16 text-right shrink-0 text-3xs uppercase tracking-wider text-muted-foreground">
        Estimated
      </span>
      {sortHeader("Savings", "savings", "w-14 justify-end shrink-0")}
    </FileListHeader>
  );

  const waiting = estimating || pending;
  const actions = (
    <ActionRow
      count={selected.size}
      bytes={selectedBytes}
      summary={
        <ImageSelectionEstimate
          totals={totals.selection}
          sampleCount={sampleCount}
          estimating={waiting}
        />
      }
      selecting={mode.selecting}
      onStart={mode.start}
      onStop={mode.stop}
      onAll={() => mode.pick(orderedIds)}
      onNone={selectNone}
      onInvert={() => mode.pick(orderedIds.filter((id) => !selected.has(id)))}
      allDisabled={free.length === 0 || selected.size === free.length}
      onSmart={() => setSmartOpen(true)}
      also={
        convertedCount > 0 && (
          <ConvertedHint count={convertedCount} to={targetLabel} transparency={toJpeg} />
        )
      }
      notice={
        <>
          <PageJobNotes jobs={jobs} />
          {skipped.library === libraryId && skipped.list.length > 0 && (
            <SkippedNote
              skipped={skipped.list}
              files={files ?? []}
              onDismiss={() => setSkipped({ library: null, list: [] })}
            />
          )}
        </>
      }
      options={{
        value: settings.summary,
        onOpen: () => drawer.setOpen(true),
        hidden: drawer.docked && drawer.open,
      }}
    >
      <Button
        size="sm"
        onClick={handleStart}
        disabled={selected.size === 0 || jobs.starting || !liveSettled}
        title={!liveSettled ? "Checking for Live Photos…" : undefined}
        className="pointer-coarse:h-11"
      >
        {jobs.starting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Zap className="h-4 w-4" />}
        {startLabel(selected.size, jobs.anyActive)}
      </Button>
    </ActionRow>
  );

  return (
    <div ref={pageRef} className="p-4 md:p-8">
      {viewing && <ImageViewerModal img={viewing} onClose={() => setViewing(null)} />}
      <SmartSelectDialog
        open={smartOpen}
        onOpenChange={setSmartOpen}
        options={smartOptions}
        rows={free}
        registry={imageFields}
        estimate={
          allEstimated ? (f) => f.size * (groupRatio(estimate, f.extension) as number) : undefined
        }
        hasSelection={selected.size > 0}
        onSelect={(ids, add) => mode.pick(add ? [...selected, ...ids] : ids)}
      />

      <TooltipProvider delayDuration={150}>
        <DrawerPage
          drawer={drawer}
          title="Compression options"
          description="Format, quality and size, with an estimate worked out from a few sample images."
          settings={<ImageCompressOptions settings={settings} drawer={drawer} />}
          footer={
            matching && (
              <ImageCompressTotals
                fileCount={matching.length}
                viewBytes={viewBytes}
                selectedCount={selectedFiles.length}
                selectedBytes={selectedBytes}
                selection={totals.selection}
                view={totals.library}
                sampleCount={sampleCount}
                budgetExhausted={estimate?.budget_exhausted ?? false}
                estimating={waiting}
                stale={stale}
              />
            )
          }
        >
          <div className="space-y-6">
            <div>
              <PageTitle>Compress</PageTitle>
              <p className="text-sm text-muted-foreground mt-1">
                Make images smaller by changing their format, quality or size. Originals go to{" "}
                <code className="font-mono text-xs">_originals/</code> when enabled.
              </p>
            </div>

            <ShellBody
              shell={shell}
              scroller={scroller}
              icon={ImagesIcon}
              layout={{ mode: viewMode, onMode: setViewMode, size: gridSize, onSize: setGridSize }}
              cardKind="image"
              sort={sort.control}
              search={search}
              onSearch={setSearch}
              registry={imageFields}
              builder={builder}
              error={error}
              actions={actions}
            >
              {scanBar && <ScanMissingBar {...scanBar} />}
              {!view || !sorted ? (
                <GridSkeleton cardKind="image" />
              ) : sorted.length === 0 ? (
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
                  selecting={mode.selecting}
                  jobs={{ onUndo: undo }}
                  onToggle={mode.toggle}
                  onOpen={setViewing}
                  marquee={mode.marqueeProps}
                  cardBadge={savingsBadge}
                  listHeader={listHeader}
                  columns={fileCells}
                  trailing={estimateCells}
                />
              )}
            </ShellBody>
          </div>
        </DrawerPage>
      </TooltipProvider>
      {livePrompt && (
        <LivePhotoDialog
          checking={!liveSettled}
          count={livePhotos.length}
          initial={liveChoice}
          keepClipDisabledReason={keepClipReason}
          fellBack={fellBack}
          deleteNote={deleteNote}
          onConfirm={confirmLive}
          onClose={() => setLivePrompt(false)}
        />
      )}
    </div>
  );
}
