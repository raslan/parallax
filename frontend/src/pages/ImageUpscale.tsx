import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Images as ImagesIcon, Loader2, SearchX, Sparkles } from "lucide-react";
import { ActionRow } from "@/components/ActionRow";
import { ScanMissingBar } from "@/components/browse/ScanMissingBar";
import { ShellBody } from "@/components/browse/ShellBody";
import { DrawerPage } from "@/components/drawer/DrawerPage";
import { EmptyState } from "@/components/EmptyState";
import { SkippedNote } from "@/components/image-compress/SkippedNote";
import { UpscaleOptions } from "@/components/image-upscale/UpscaleOptions";
import { UpscaleSelectionResult } from "@/components/image-upscale/UpscaleTotals";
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
import { useConfirm } from "@/hooks/useConfirm";
import { useDrawer } from "@/hooks/useDrawer";
import { useGridSize } from "@/hooks/useGridSize";
import { useImageBrowse } from "@/hooks/useImageBrowse";
import { useLiveCatalogue } from "@/hooks/useLiveCatalogue";
import { useLiveClips } from "@/hooks/useLiveClips";
import { usePageJobs } from "@/hooks/usePageJobs";
import { useRefreshAfterJob } from "@/hooks/useRefreshAfterJob";
import { useScrollParent } from "@/hooks/useScrollParent";
import { useListSelection } from "@/hooks/useSelection";
import { useSelectMode } from "@/hooks/useSelectMode";
import { useShellSort } from "@/hooks/useSort";
import { useUndoJobFile } from "@/hooks/useUndoJobFile";
import { useUpscaleSettings } from "@/hooks/useUpscaleSettings";
import { api, qk, upscaleApi } from "@/lib/api";
import { sortByValue } from "@/lib/fileRows";
import { IMAGE_SORTS } from "@/lib/fileSort";
import { describeSelection, sumSizeOf } from "@/lib/format";
import { imageFields } from "@/lib/imageFields";
import { countConvertedToJpeg } from "@/lib/imageFormats";
import { imageSortValue } from "@/lib/imageRows";
import { countGoingClips, liveClipDeletedNote, liveClipNote } from "@/lib/liveClips";
import { exceedsCap, outputDims } from "@/lib/upscale";
import type { ImageFile } from "@/types/image";
import type { UpscaleSkipped } from "@/types/upscale";

const OPEN_SECTIONS = ["quality", "resize"];
const READ_AGAIN = [qk.images(), qk.imageLibraries()];

const pixels = (f: ImageFile) => (f.width ?? 0) * (f.height ?? 0);

export function ImageUpscale() {
  const settings = useUpscaleSettings();
  const { tiers, replace, keepOriginal, effScale, effPrescale } = settings;
  const drawer = useDrawer("image-upscale", OPEN_SECTIONS);
  const confirm = useConfirm();
  const [smartOpen, setSmartOpen] = useState(false);

  const sort = useShellSort("image", IMAGE_SORTS);
  const { sortKey, sortDir } = sort;
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [gridSize, setGridSize] = useGridSize(200);
  const [viewing, setViewing] = useState<ImageFile | null>(null);
  // Kept with the library it came from, so another library's page does not show it.
  const [skipped, setSkipped] = useState<{ library: number | null; list: UpscaleSkipped[] }>({
    library: null,
    list: [],
  });
  const [scroller, pageRef] = useScrollParent();
  const { shell, view, files, matching, libraryId, builder, error, search, setSearch, scanBar } =
    useImageBrowse();
  useLiveCatalogue("image", libraryId);

  useRefreshAfterJob("image_upscale", READ_AGAIN);

  const filteredFiles = useMemo(
    () => (matching ? sortByValue(matching, (f) => imageSortValue(f, sortKey), sortDir) : null),
    [matching, sortKey, sortDir],
  );
  const selection = useListSelection(filteredFiles);
  const { selected, selectNone, orderedIds, selectedFiles } = selection;
  const jobs = usePageJobs("image_upscale");
  const { data: allJobs = [] } = useQuery({ queryKey: qk.jobs(), queryFn: () => api.getJobs() });
  // One upscale at a time: the server refuses a second.
  const running = allJobs.some(
    (j) => j.type === "image_upscale" && (j.status === "running" || j.status === "pending"),
  );
  const busy = useBusyIds("image");
  const mode = useSelectMode(selection, { busy });
  const free = useMemo(
    () => (filteredFiles ?? []).filter((f) => !busy.has(f.id)),
    [filteredFiles, busy],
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

  const smartSets = useMemo(() => {
    const set = (id: string, label: string, hint: string, picked: ImageFile[]) => {
      const ids = picked.map((f) => f.id);
      return {
        id,
        label,
        hint,
        ids,
        count: ids.length,
        bytes: picked.reduce((s, f) => s + f.size, 0),
      };
    };
    const below = (cap: number, label: string) =>
      set(
        label,
        `smaller than ${label}`,
        `Images whose short side is under ${cap} pixels`,
        free.filter((f) => f.width && f.height && Math.min(f.width, f.height) < cap),
      );
    return [
      { ...set("all", "shown", "Every image shown", free), heading: "Select all" },
      below(720, "720p"),
      below(1080, "1080p"),
      below(2160, "4K"),
    ];
  }, [free]);
  const smartOptions: SmartSelectOption[] = smartSets.map(({ ids, ...s }) => ({
    ...s,
    active: ids.length > 0 && ids.length === selected.size && ids.every((i) => selected.has(i)),
    onSelect: () => mode.pick(ids),
  }));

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
  const overCap = sampleDims
    ? exceedsCap(sampleDims.w, sampleDims.h, effScale, effPrescale)
    : false;
  const out = sampleDims ? outputDims(sampleDims.w, sampleDims.h, effScale, effPrescale) : null;

  const undo = useUndoJobFile("image");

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
        } Choose "Replace" instead to move them to originals.`,
        confirmText: "Replace",
        destructive: true,
      }))
    )
      return;
    // Replace moves each Live Photo's clip along with it, so say so.
    if (
      replace &&
      keepOriginal &&
      (goingClips > 0 || !liveReady) &&
      !(await confirm({
        title: "Move clips to originals too?",
        description: liveReady
          ? `${liveClipNote(goingClips)} They go to _originals/ with their photos and can be restored.`
          : "Could not check for Live Photos. The clips of any among these go to _originals/ with their photos and can be restored.",
        confirmText: "Replace",
        destructive: false,
      }))
    )
      return;
    const ids = selectedFiles.map((f) => f.id);
    const queued = await jobs.queue(async () => {
      const res = await upscaleApi.start(settings.request(ids));
      setSkipped({ library: libraryId, list: res.skipped });
      return res;
    });
    if (queued) mode.stop();
  };

  const result = <UpscaleSelectionResult out={out} overCap={overCap} />;
  const actions = (
    <ActionRow
      count={selected.size}
      bytes={selectedBytes}
      summary={result}
      selecting={mode.selecting}
      onStart={mode.start}
      onStop={mode.stop}
      onAll={() => mode.pick(orderedIds)}
      onNone={selectNone}
      onInvert={() => mode.pick(orderedIds.filter((id) => !selected.has(id)))}
      allDisabled={free.length === 0 || selected.size === free.length}
      onSmart={() => setSmartOpen(true)}
      also={
        overCap
          ? // The row drops its result while the drawer is beside it and it is narrow.
            drawer.docked &&
            drawer.open && (
              <UpscaleSelectionResult out={out} overCap className="@min-[52rem]/row:hidden" />
            )
          : convertedCount > 0 && <ConvertedHint count={convertedCount} to="JPEG" transparency />
      }
      notice={
        <>
          {running && <p>An upscale is already running</p>}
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
        value: `${settings.current?.label ?? settings.tier} · ${settings.sizeLabel}`,
        onOpen: () => drawer.setOpen(true),
        hidden: drawer.docked && drawer.open,
      }}
    >
      <Button
        size="sm"
        onClick={() => void handleStart()}
        disabled={
          selected.size === 0 ||
          running ||
          jobs.starting ||
          overCap ||
          tiers.length === 0 ||
          !liveSettled
        }
        className="pointer-coarse:h-11"
      >
        {jobs.starting ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : (
          <Sparkles className="h-4 w-4" />
        )}
        {selected.size === 0 ? "Upscale" : `Upscale ${selected.size.toLocaleString()}`}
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
        hasSelection={selected.size > 0}
        onSelect={(ids, add) => mode.pick(add ? [...selected, ...ids] : ids)}
      />

      <TooltipProvider delayDuration={150}>
        <DrawerPage
          drawer={drawer}
          title="Upscale options"
          description="Pick a quality tier and the size of the new copy."
          settings={<UpscaleOptions settings={settings} drawer={drawer} sampleDims={sampleDims} />}
        >
          <div className="space-y-6">
            <div>
              <PageTitle>Upscale</PageTitle>
              <p className="text-sm text-muted-foreground mt-1">
                Make bigger copies of your images. Each copy is saved next to its original, or takes
                its place if you choose.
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
              {!view || !filteredFiles ? (
                <GridSkeleton cardKind="image" />
              ) : filteredFiles.length === 0 ? (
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
                  items={filteredFiles}
                  viewMode={viewMode}
                  cardSize={gridSize}
                  scrollElement={scroller}
                  selected={selected}
                  selecting={mode.selecting}
                  jobs={{ onUndo: undo }}
                  onToggle={mode.toggle}
                  onOpen={setViewing}
                  marquee={mode.marqueeProps}
                />
              )}
            </ShellBody>
          </div>
        </DrawerPage>
      </TooltipProvider>
    </div>
  );
}
