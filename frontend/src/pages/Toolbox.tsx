import { useMemo, useState } from "react";
import { Film, SearchX } from "lucide-react";
import { ActionRow } from "@/components/ActionRow";
import { ShellBody } from "@/components/browse/ShellBody";
import { DrawerPage } from "@/components/drawer/DrawerPage";
import { EmptyState } from "@/components/EmptyState";
import { VideoFileBrowser } from "@/components/files/VideoFileBrowser";
import { PageJobNotes } from "@/components/jobs/PageJobNotes";
import { PageTitle } from "@/components/PageTitle";
import { GridSkeleton } from "@/components/Skeletons";
import { SmartSelectDialog } from "@/components/SmartSelectDialog";
import { VideoFixOptions } from "@/components/toolbox/VideoFixOptions";
import { FixButton } from "@/components/toolbox/FixButton";
import { ToolboxListHeader } from "@/components/toolbox/ToolboxListHeader";
import { TrimBadge, TrimCell } from "@/components/toolbox/TrimPreview";
import { TooltipProvider } from "@/components/ui/tooltip";
import { VideoPlayerModal } from "@/components/VideoPlayerModal";
import { useBusyIds } from "@/hooks/useBusyIds";
import { useDrawer } from "@/hooks/useDrawer";
import { useFixes } from "@/hooks/useFixes";
import { useGridSize } from "@/hooks/useGridSize";
import { useLiveCatalogue } from "@/hooks/useLiveCatalogue";
import { usePageJobs } from "@/hooks/usePageJobs";
import { useScrollParent } from "@/hooks/useScrollParent";
import { useListSelection } from "@/hooks/useSelection";
import { useSelectMode } from "@/hooks/useSelectMode";
import { useShellVideoFiles } from "@/hooks/useShellFiles";
import { useShellPlace } from "@/hooks/useShellPlace";
import { useShellSort } from "@/hooks/useSort";
import { useTrim } from "@/hooks/useTrim";
import { useUndoJobFile } from "@/hooks/useUndoJobFile";
import { api, toolboxApi } from "@/lib/api";
import { videoFields } from "@/lib/videoFields";
import { videoSortValue } from "@/lib/videoRows";
import { searchByName, sortByValue } from "@/lib/fileRows";
import { VIDEO_SORTS } from "@/lib/fileSort";
import {
  fixesLine,
  VIDEO_FIX_DEFAULTS,
  VIDEO_FIX_LABELS,
  VIDEO_FIX_ORDER,
} from "@/lib/toolboxFixes";
import type { VideoFile } from "@/types/file";

export function Toolbox() {
  const [scroller, pageRef] = useScrollParent();
  const { builder, search, setSearch } = useShellPlace("video", videoFields);
  const { evaluate } = builder;
  const { shell, libraryId, files } = useShellVideoFiles();

  const fixes = useFixes(VIDEO_FIX_ORDER, VIDEO_FIX_DEFAULTS);
  const [keepOriginal, setKeepOriginal] = useState(true);
  const drawer = useDrawer("toolbox", []);

  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [gridSize, setGridSize] = useGridSize(200);
  const sort = useShellSort("video", VIDEO_SORTS);
  const { sortKey, sortDir } = sort;
  const [playingFile, setPlayingFile] = useState<VideoFile | null>(null);
  const [smartOpen, setSmartOpen] = useState(false);

  // A file added, removed or changed in the open library: read its rows again.
  useLiveCatalogue("video", libraryId);

  const filteredFiles = useMemo(
    () =>
      files
        ? sortByValue(
            searchByName(
              files.filter((f) => evaluate(f)),
              search,
            ),
            (f) => videoSortValue(f, sortKey),
            sortDir,
          )
        : null,
    [files, evaluate, search, sortKey, sortDir],
  );
  const selection = useListSelection(filteredFiles);
  const { selected, setSelected, selectNone, orderedIds, selectedFiles } = selection;
  const jobs = usePageJobs("toolbox_fix");
  const busy = useBusyIds("video");
  const mode = useSelectMode(selection, { busy });
  const free = useMemo(
    () => (filteredFiles ?? []).filter((f) => !busy.has(f.id)),
    [filteredFiles, busy],
  );

  const { values } = fixes;
  const trim = useTrim(fixes.has("trim"), values, selectedFiles, setSelected);
  const hasFix = fixes.inUse.length > 0;

  const undo = useUndoJobFile("video");
  const handleStart = async () => {
    if (selectedFiles.length === 0 || !hasFix) return;
    const ids = selectedFiles.map((f) => f.id);
    const queued = await jobs.queue(() =>
      toolboxApi.start({
        file_ids: ids,
        trim_start: trim.start,
        trim_end: trim.end,
        audio_channel: fixes.has("audio") ? values.audioChannel : null,
        rotate_deg: fixes.has("rotate") ? values.rotateDeg : null,
        normalize: fixes.has("normalize"),
        repair_audio: fixes.has("repair"),
        faststart: fixes.has("faststart"),
        sync_offset_ms: fixes.has("sync") && values.syncOffsetMs !== 0 ? values.syncOffsetMs : null,
        keep_original: keepOriginal,
      }),
    );
    if (queued) mode.stop();
  };

  const listHeader = <ToolboxListHeader sort={sort} trimming={trim.trimming} />;

  const actions = (
    <ActionRow
      count={selected.size}
      bytes={selectedFiles.reduce((sum, f) => sum + f.size, 0)}
      selecting={mode.selecting}
      onStart={mode.start}
      onStop={mode.stop}
      onAll={() => mode.pick(orderedIds)}
      onNone={selectNone}
      onInvert={() => mode.pick(orderedIds.filter((id) => !selected.has(id)))}
      allDisabled={free.length === 0 || selected.size === free.length}
      onSmart={() => setSmartOpen(true)}
      skip={trim.skip}
      notice={<PageJobNotes jobs={jobs} />}
      options={{
        value: fixesLine(fixes.inUse, VIDEO_FIX_LABELS),
        onOpen: () => drawer.setOpen(true),
        hidden: drawer.docked && drawer.open,
      }}
    >
      <FixButton
        count={selected.size}
        hasFix={hasFix}
        starting={jobs.starting}
        queued={jobs.anyActive}
        onClick={() => void handleStart()}
      />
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
        options={[]}
        rows={free}
        registry={videoFields}
        hasSelection={selected.size > 0}
        onSelect={(ids, add) => mode.pick(add ? [...selected, ...ids] : ids)}
      />

      <TooltipProvider delayDuration={150}>
        <DrawerPage
          drawer={drawer}
          title="Toolbox options"
          description="Stack as many as you need — one job, one pass."
          settings={
            <VideoFixOptions
              values={values}
              onChange={fixes.change}
              inUse={fixes.inUse}
              drawer={drawer}
              onAdd={fixes.add}
              onRemove={fixes.remove}
              keepOriginal={keepOriginal}
              onKeepOriginal={setKeepOriginal}
            />
          }
        >
          <div className="space-y-6">
            <div>
              <PageTitle>Toolbox</PageTitle>
              <p className="text-sm text-muted-foreground mt-1">
                Trim, fix audio, rotate, normalize, and other lossless-where-possible per-file
                fixes. Stack as many as you need — one job, one pass. Originals saved to{" "}
                <code className="font-mono text-xs">_originals/</code> when enabled.
              </p>
            </div>

            <ShellBody
              shell={shell}
              scroller={scroller}
              icon={Film}
              layout={{ mode: viewMode, onMode: setViewMode, size: gridSize, onSize: setGridSize }}
              cardKind="video"
              sort={sort.control}
              search={search}
              onSearch={setSearch}
              registry={videoFields}
              builder={builder}
              actions={actions}
            >
              {!filteredFiles ? (
                <GridSkeleton cardKind="video" />
              ) : filteredFiles.length === 0 ? (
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
                  turn={fixes.has("rotate") ? values.rotateDeg : undefined}
                  scrollElement={scroller}
                  selected={selected}
                  selecting={mode.selecting}
                  jobs={{ onUndo: undo }}
                  onToggle={mode.toggle}
                  cardBadge={
                    trim.trimming
                      ? (f) => <TrimBadge duration={f.duration} start={trim.start} end={trim.end} />
                      : undefined
                  }
                  onPlay={setPlayingFile}
                  marquee={mode.marqueeProps}
                  listHeader={listHeader}
                  trailing={
                    trim.trimming
                      ? (f) => <TrimCell duration={f.duration} start={trim.start} end={trim.end} />
                      : undefined
                  }
                />
              )}
            </ShellBody>
          </div>
        </DrawerPage>
      </TooltipProvider>
    </div>
  );
}
