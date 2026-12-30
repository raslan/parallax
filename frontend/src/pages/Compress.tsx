import { useMemo, useState } from "react";
import { Film, Loader2, SearchX, Zap } from "lucide-react";
import { ActionRow } from "@/components/ActionRow";
import { ShellBody } from "@/components/browse/ShellBody";
import {
  EstimateBadge,
  EstimateCells,
  SelectionEstimate,
} from "@/components/compress/CompressEstimates";
import { CompressNotice } from "@/components/compress/CompressNotice";
import { CompressSettings } from "@/components/compress/CompressSettings";
import { CompressTotals } from "@/components/compress/CompressTotals";
import { DrawerPage } from "@/components/drawer/DrawerPage";
import { EmptyState } from "@/components/EmptyState";
import { ColHeader, FileListHeader } from "@/components/FileSelectGrid";
import { VideoFileBrowser } from "@/components/files/VideoFileBrowser";
import { PageJobNotes } from "@/components/jobs/PageJobNotes";
import { PageTitle } from "@/components/PageTitle";
import { GridSkeleton } from "@/components/Skeletons";
import { SmartSelectDialog } from "@/components/SmartSelectDialog";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { VideoPlayerModal } from "@/components/VideoPlayerModal";
import { useBusyIds } from "@/hooks/useBusyIds";
import { useCompressSettings } from "@/hooks/useCompressSettings";
import { useDrawer } from "@/hooks/useDrawer";
import { useGridSize } from "@/hooks/useGridSize";
import { useLiveCatalogue } from "@/hooks/useLiveCatalogue";
import { usePageJobs } from "@/hooks/usePageJobs";
import { useScrollParent } from "@/hooks/useScrollParent";
import { useListSelection } from "@/hooks/useSelection";
import { useSelectMode } from "@/hooks/useSelectMode";
import { useShellVideoFiles } from "@/hooks/useShellFiles";
import { useShellPlace } from "@/hooks/useShellPlace";
import { useShellSort } from "@/hooks/useSort";
import { useUndoJobFile } from "@/hooks/useUndoJobFile";
import { api, compressApi } from "@/lib/api";
import { getErrorMessage } from "@/lib/api/client";
import { estimateFile, savingsPct, totalsOf } from "@/lib/compressFile";
import { compressSettingsLine } from "@/lib/compressLine";
import { compressSmartSets } from "@/lib/compressSmartSets";
import { searchByName, sortByValue } from "@/lib/fileRows";
import { VIDEO_SORTS, type FileSort, type SortOption } from "@/lib/fileSort";
import { videoFields } from "@/lib/videoFields";
import { videoSortValue } from "@/lib/videoRows";
import type { HeavyField } from "@/types/catalogue";
import type { VideoFile } from "@/types/file";

type SortKey = FileSort | "savings";

const SORTS: SortOption<SortKey>[] = [...VIDEO_SORTS, { value: "savings", label: "Savings" }];

// The estimate reads each file's audio tracks, which the slim catalogue row does not carry.
const COMPRESS_HEAVY: HeavyField[] = ["audio_tracks"];

const OPEN_SECTIONS = ["codec", "crf"];

function startLabel(count: number, queued: boolean): string {
  if (count === 0) return "Compress";
  const n = count.toLocaleString();
  return queued ? `Add ${n} to queue` : `Compress ${n} video${count === 1 ? "" : "s"}`;
}

export function Compress() {
  const [scroller, pageRef] = useScrollParent();
  const { builder, search, setSearch } = useShellPlace("video", videoFields);
  const { evaluate } = builder;
  const { shell, current, files, heavyQ } = useShellVideoFiles(COMPRESS_HEAVY);

  const settings = useCompressSettings(files, heavyQ.dataUpdatedAt);
  const { enc } = settings;
  const drawer = useDrawer("compress", OPEN_SECTIONS);

  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [gridSize, setGridSize] = useGridSize(200);
  const sort = useShellSort("video", SORTS);
  const { sortKey, sortDir } = sort;
  const [playingFile, setPlayingFile] = useState<VideoFile | null>(null);
  const [smartOpen, setSmartOpen] = useState(false);

  // A file added, removed or changed in the open library: read its rows again.
  useLiveCatalogue("video", current?.libraries.find((l) => l.kind === "video")?.id);

  const displayFiles = useMemo(
    () =>
      files
        ? sortByValue(
            files.filter((f) => evaluate(f)),
            (f) =>
              sortKey === "savings"
                ? savingsPct(f.size, estimateFile(f, enc).bytes)
                : videoSortValue(f, sortKey),
            sortDir,
          )
        : null,
    [files, evaluate, sortKey, sortDir, enc],
  );
  const shown = useMemo(
    () => (displayFiles ? searchByName(displayFiles, search) : null),
    [displayFiles, search],
  );
  const selection = useListSelection(shown);
  const { selected, setSelected, selectNone, orderedIds, selectedFiles } = selection;
  const jobs = usePageJobs("compress");
  const busy = useBusyIds("video");
  const mode = useSelectMode(selection, { busy });
  const free = useMemo(() => (shown ?? []).filter((f) => !busy.has(f.id)), [shown, busy]);

  // Depends on the settings through the estimates, so not redone on every selection change.
  const { codecs, resolutions, maxResolution } = settings;
  const smartSets = useMemo(
    () => compressSmartSets(free, { codecs, resolutions, maxResolution, enc }),
    [free, codecs, resolutions, maxResolution, enc],
  );
  const smartOptions = smartSets.map(({ ids, ...s }) => ({
    ...s,
    active: ids.length > 0 && ids.length === selected.size && ids.every((id) => selected.has(id)),
    onSelect: () => mode.pick(ids),
  }));

  const viewTotals = useMemo(() => totalsOf(shown ?? [], enc), [shown, enc]);
  const picked = totalsOf(selectedFiles, enc);

  const { combine } = settings;
  const counted = selectedFiles.length > 0 ? selectedFiles : (shown ?? []);
  const combineCounts = combine
    ? {
        combined: counted.filter((f) => combine.ids.has(f.id)).length,
        skipped: counted.filter((f) => combine.skipped.has(f.id)).length,
      }
    : null;

  const undo = useUndoJobFile("video");
  const handleStart = async () => {
    if (selectedFiles.length === 0) return;
    const ids = selectedFiles.map((f) => f.id);
    if (await jobs.queue(() => compressApi.start(settings.request(ids)))) mode.stop();
  };

  const estimateOf = (f: VideoFile) => ({ size: f.size, ...estimateFile(f, enc) });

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
      {sortHeader("Codec", "codec", "w-14 justify-end shrink-0")}
      {sortHeader("Duration", "duration", "w-14 justify-end shrink-0")}
      {sortHeader("Current", "size", "w-16 justify-end shrink-0")}
      <span className="w-16 text-right shrink-0 text-3xs uppercase tracking-wider text-muted-foreground">
        Estimated
      </span>
      {sortHeader("Savings", "savings", "w-24 justify-end shrink-0")}
    </FileListHeader>
  );

  const actions = (
    <ActionRow
      count={selected.size}
      bytes={picked.size}
      summary={<SelectionEstimate totals={picked} />}
      selecting={mode.selecting}
      onStart={mode.start}
      onStop={mode.stop}
      onAll={() => mode.pick(orderedIds)}
      onNone={selectNone}
      onInvert={() => mode.pick(orderedIds.filter((id) => !selected.has(id)))}
      allDisabled={free.length === 0 || selected.size === free.length}
      onSmart={() => setSmartOpen(true)}
      notice={
        <>
          <CompressNotice
            settings={settings}
            selectedFiles={selectedFiles}
            onLeaveOut={(ids) =>
              setSelected((prev) => new Set([...prev].filter((id) => !ids.has(id))))
            }
          />
          <PageJobNotes jobs={jobs} />
        </>
      }
      settings={{
        label: "Settings",
        value: compressSettingsLine(settings),
        onOpen: () => drawer.setOpen(true),
        hidden: drawer.docked && drawer.open,
      }}
    >
      <Button
        size="sm"
        onClick={() => void handleStart()}
        disabled={selected.size === 0 || jobs.starting || settings.nothingToDo}
        className="pointer-coarse:h-11"
      >
        {jobs.starting ? (
          <Loader2 className="h-4 w-4 mr-2 animate-spin" />
        ) : (
          <Zap className="h-4 w-4 mr-2" />
        )}
        {startLabel(selected.size, jobs.anyActive)}
      </Button>
    </ActionRow>
  );

  return (
    <div ref={pageRef} className="p-4 md:p-8">
      {playingFile && (
        <VideoPlayerModal
          catalogue="video"
          file={playingFile}
          streamUrl={api.streamUrl(playingFile.id)}
          subtitleTracksUrl={api.subtitleTracksUrl(playingFile.id)}
          onClose={() => setPlayingFile(null)}
        />
      )}
      <SmartSelectDialog
        open={smartOpen}
        onOpenChange={setSmartOpen}
        options={smartOptions}
        rows={free}
        registry={videoFields}
        estimate={(f) => estimateFile(f, enc).bytes}
        hasSelection={selected.size > 0}
        onSelect={(ids, add) => mode.pick(add ? [...selected, ...ids] : ids)}
      />

      <TooltipProvider delayDuration={150}>
        <DrawerPage
          drawer={drawer}
          title="Encoding settings"
          description="Codec, speed, and quality — with a live size estimate for the files in view."
          settings={
            <CompressSettings
              settings={settings}
              drawer={drawer}
              combineCounts={combineCounts}
              combineError={
                settings.combineError
                  ? getErrorMessage(
                      settings.combineError,
                      "Could not check which files can be combined",
                    )
                  : null
              }
            />
          }
          footer={shown && <CompressTotals view={viewTotals} selected={picked} />}
        >
          <div className="space-y-6">
            <div>
              <PageTitle>Compress</PageTitle>
              <p className="text-sm text-muted-foreground mt-1">
                Re-encode library files with modern codecs to reduce storage. Originals saved to{" "}
                <code className="font-mono text-xs">_originals/</code> when enabled.
              </p>
            </div>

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
              error={
                heavyQ.error ? { error: heavyQ.error, retry: () => void heavyQ.refetch() } : null
              }
              actions={actions}
            >
              {!shown || heavyQ.isLoading ? (
                <GridSkeleton />
              ) : shown.length === 0 ? (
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
                  items={shown}
                  viewMode={viewMode}
                  cardSize={gridSize}
                  scrollElement={scroller}
                  selected={selected}
                  selecting={mode.selecting}
                  jobs={{ onUndo: undo }}
                  onToggle={mode.toggle}
                  onPlay={setPlayingFile}
                  marquee={mode.marqueeProps}
                  cardBadge={(f) => <EstimateBadge {...estimateOf(f)} />}
                  listHeader={listHeader}
                  trailing={(f) => <EstimateCells {...estimateOf(f)} />}
                />
              )}
            </ShellBody>
          </div>
        </DrawerPage>
      </TooltipProvider>
    </div>
  );
}
