import { useMemo, useState } from "react";
import { AudioLines, SearchX } from "lucide-react";
import { ActionRow } from "@/components/ActionRow";
import { ShellBody } from "@/components/browse/ShellBody";
import { DrawerPage } from "@/components/drawer/DrawerPage";
import { EmptyState } from "@/components/EmptyState";
import { AudioFileBrowser } from "@/components/files/AudioFileBrowser";
import { PageJobNotes } from "@/components/jobs/PageJobNotes";
import { PageTitle } from "@/components/PageTitle";
import { ListSkeleton } from "@/components/Skeletons";
import { SmartSelectDialog } from "@/components/SmartSelectDialog";
import { AudioFixOptions } from "@/components/toolbox/AudioFixOptions";
import { FixButton } from "@/components/toolbox/FixButton";
import { ToolboxListHeader } from "@/components/toolbox/ToolboxListHeader";
import { TrimCell } from "@/components/toolbox/TrimPreview";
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
import { useShellAudioFiles } from "@/hooks/useShellFiles";
import { useShellPlace } from "@/hooks/useShellPlace";
import { useShellSort } from "@/hooks/useSort";
import { useTrim } from "@/hooks/useTrim";
import { useUndoJobFile } from "@/hooks/useUndoJobFile";
import { audioFilesApi, audioToolboxApi } from "@/lib/api";
import { audioFields } from "@/lib/audioFields";
import { audioSortValue } from "@/lib/audioRows";
import { searchByName, sortByValue } from "@/lib/fileRows";
import { AUDIO_SORTS } from "@/lib/fileSort";
import {
  fixesLine,
  AUDIO_FIX_DEFAULTS,
  AUDIO_FIX_LABELS,
  AUDIO_FIX_ORDER,
} from "@/lib/toolboxFixes";
import type { AudioFile } from "@/types/audio";

export function AudioToolbox() {
  const [scroller, pageRef] = useScrollParent();
  const { builder, search, setSearch } = useShellPlace("audio", audioFields);
  const { evaluate } = builder;
  const { shell, libraryId, files } = useShellAudioFiles();

  const fixes = useFixes(AUDIO_FIX_ORDER, AUDIO_FIX_DEFAULTS);
  const [keepOriginal, setKeepOriginal] = useState(true);
  const drawer = useDrawer("audio-toolbox", []);

  const sort = useShellSort("audio", AUDIO_SORTS);
  const { sortKey, sortDir } = sort;
  const [playing, setPlaying] = useState<AudioFile | null>(null);
  const [smartOpen, setSmartOpen] = useState(false);
  // Folders only: audio files have no thumbnails, so they are always a list.
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [gridSize, setGridSize] = useGridSize(200);

  // A file added, removed or changed in the open library: read its rows again.
  useLiveCatalogue("audio", libraryId);

  const filteredFiles = useMemo(
    () =>
      files
        ? sortByValue(
            searchByName(
              files.filter((f) => evaluate(f)),
              search,
            ),
            (f) => audioSortValue(f, sortKey),
            sortDir,
          )
        : null,
    [files, evaluate, search, sortKey, sortDir],
  );
  const selection = useListSelection(filteredFiles);
  const { selected, setSelected, selectNone, orderedIds, selectedFiles } = selection;
  const jobs = usePageJobs("audio_toolbox");
  const busy = useBusyIds("audio");
  const mode = useSelectMode(selection, { busy });
  const free = useMemo(
    () => (filteredFiles ?? []).filter((f) => !busy.has(f.id)),
    [filteredFiles, busy],
  );

  const { values } = fixes;
  const trim = useTrim(fixes.has("trim"), values, selectedFiles, setSelected);
  const hasFix = fixes.inUse.length > 0;

  const undo = useUndoJobFile("audio");
  const handleStart = async () => {
    if (selectedFiles.length === 0 || !hasFix) return;
    const ids = selectedFiles.map((f) => f.id);
    const queued = await jobs.queue(() =>
      audioToolboxApi.start({
        file_ids: ids,
        trim_start: trim.start,
        trim_end: trim.end,
        channel_op: fixes.has("channel") ? values.channelOp : null,
        normalize: fixes.has("normalize"),
        repair_audio: fixes.has("repair"),
        to_m4a: fixes.has("m4a"),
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
        value: fixesLine(fixes.inUse, AUDIO_FIX_LABELS),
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
      {playing && (
        <VideoPlayerModal
          catalogue="audio"
          file={playing}
          streamUrl={audioFilesApi.streamUrl(playing.id)}
          isAudio
          onClose={() => setPlaying(null)}
        />
      )}
      <SmartSelectDialog
        open={smartOpen}
        onOpenChange={setSmartOpen}
        options={[]}
        rows={free}
        registry={audioFields}
        hasSelection={selected.size > 0}
        onSelect={(ids, add) => mode.pick(add ? [...selected, ...ids] : ids)}
      />

      <TooltipProvider delayDuration={150}>
        <DrawerPage
          drawer={drawer}
          title="Toolbox options"
          description="Stack as many as you need, one job, one pass."
          settings={
            <AudioFixOptions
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
                Trim, fix channels, normalize loudness, repair audio and repackage Opus to M4A —
                stack as many as you need, one job, one pass. Originals saved to{" "}
                <code className="font-mono text-xs">_originals/</code> when enabled.
              </p>
            </div>

            <ShellBody
              shell={shell}
              scroller={scroller}
              icon={AudioLines}
              layout={{ mode: viewMode, onMode: setViewMode, size: gridSize, onSize: setGridSize }}
              sort={sort.control}
              search={search}
              onSearch={setSearch}
              registry={audioFields}
              builder={builder}
              actions={actions}
            >
              {!filteredFiles ? (
                <ListSkeleton />
              ) : filteredFiles.length === 0 ? (
                <EmptyState
                  icon={files && files.length > 0 ? SearchX : AudioLines}
                  title="No files found"
                  description={
                    files && files.length > 0
                      ? "No files match your filters."
                      : "No files in this folder."
                  }
                  size="sm"
                />
              ) : (
                <AudioFileBrowser
                  items={filteredFiles}
                  scrollElement={scroller}
                  selected={selected}
                  selecting={mode.selecting}
                  jobs={{ onUndo: undo }}
                  onToggle={mode.toggle}
                  onPlay={setPlaying}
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
