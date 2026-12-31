import { useMemo, useState } from "react";
import { AudioLines, Loader2, SearchX, Zap } from "lucide-react";
import { ActionRow } from "@/components/ActionRow";
import { AudioCompressOptions } from "@/components/audio-compress/AudioCompressOptions";
import {
  AudioCompressTotals,
  AudioSelectionEstimate,
} from "@/components/audio-compress/AudioCompressTotals";
import { ShellBody } from "@/components/browse/ShellBody";
import { DrawerPage } from "@/components/drawer/DrawerPage";
import { EmptyState } from "@/components/EmptyState";
import { ColHeader, FileListHeader } from "@/components/FileSelectGrid";
import { AudioFileBrowser } from "@/components/files/AudioFileBrowser";
import { PageJobNotes } from "@/components/jobs/PageJobNotes";
import { PageTitle } from "@/components/PageTitle";
import { ListSkeleton } from "@/components/Skeletons";
import type { SmartSelectOption } from "@/components/SmartSelect";
import { SmartSelectDialog } from "@/components/SmartSelectDialog";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { VideoPlayerModal } from "@/components/VideoPlayerModal";
import { useAudioCompressSettings } from "@/hooks/useAudioCompressSettings";
import { useBusyIds } from "@/hooks/useBusyIds";
import { useDrawer } from "@/hooks/useDrawer";
import { useGridSize } from "@/hooks/useGridSize";
import { useLiveCatalogue } from "@/hooks/useLiveCatalogue";
import { usePageJobs } from "@/hooks/usePageJobs";
import { useRefreshAfterJob } from "@/hooks/useRefreshAfterJob";
import { useScrollParent } from "@/hooks/useScrollParent";
import { useListSelection } from "@/hooks/useSelection";
import { useSelectMode } from "@/hooks/useSelectMode";
import { useShellAudioFiles } from "@/hooks/useShellFiles";
import { useShellPlace } from "@/hooks/useShellPlace";
import { useShellSort } from "@/hooks/useSort";
import { useUndoJobFile } from "@/hooks/useUndoJobFile";
import { audioCompressApi, audioFilesApi } from "@/lib/api";
import { audioFields } from "@/lib/audioFields";
import { audioSortValue } from "@/lib/audioRows";
import { searchByName, sortByValue } from "@/lib/fileRows";
import { AUDIO_SORTS, type FileSort, type SortOption } from "@/lib/fileSort";
import { formatSize } from "@/lib/format";
import type { AudioFile } from "@/types/audio";

type SortKey = FileSort | "estimated";

const SORTS: SortOption<SortKey>[] = [...AUDIO_SORTS, { value: "estimated", label: "Estimated" }];
const OPEN_SECTIONS = ["codec", "bitrate"];
const READ_AGAIN = [["audio-files"]];

function startLabel(count: number, queued: boolean): string {
  if (count === 0) return "Compress";
  const n = count.toLocaleString();
  return queued ? `Add ${n} to queue` : `Compress ${n} file${count === 1 ? "" : "s"}`;
}

export function AudioCompress() {
  const [scroller, pageRef] = useScrollParent();
  const { builder, search, setSearch } = useShellPlace("audio", audioFields);
  const { evaluate } = builder;
  const { shell, libraryId, files } = useShellAudioFiles();

  const settings = useAudioCompressSettings(libraryId);
  const { codecs, codec, bitrate, aboveTarget, skips, estimate } = settings;
  const drawer = useDrawer("audio-compress", OPEN_SECTIONS);

  const sort = useShellSort("audio", SORTS);
  const { sortKey, sortDir } = sort;
  const [playing, setPlaying] = useState<AudioFile | null>(null);
  // Folders only: audio files have no thumbnails, so they are always a list.
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [gridSize, setGridSize] = useGridSize(200);
  const [smartOpen, setSmartOpen] = useState(false);

  // A file added, removed or changed in the open library: read its rows again.
  useLiveCatalogue("audio", libraryId);
  useRefreshAfterJob("audio_compress", READ_AGAIN);

  const shown = useMemo(
    () =>
      files
        ? sortByValue(
            searchByName(
              files.filter((f) => evaluate(f)),
              search,
            ),
            (f) => (sortKey === "estimated" ? estimate(f) : audioSortValue(f, sortKey)),
            sortDir,
          )
        : null,
    [files, evaluate, search, sortKey, sortDir, estimate],
  );
  const selection = useListSelection(shown);
  const { selected, setSelected, selectNone, orderedIds, selectedFiles } = selection;
  const jobs = usePageJobs("audio_compress");
  const busy = useBusyIds("audio");
  const mode = useSelectMode(selection, { busy });
  const free = useMemo(() => (shown ?? []).filter((f) => !busy.has(f.id)), [shown, busy]);

  const totalOf = (list: AudioFile[]) => ({
    count: list.length,
    size: list.reduce((s, f) => s + f.size, 0),
    estimated: list.reduce((s, f) => s + estimate(f), 0),
  });
  const picked = totalOf(selectedFiles);

  // Quick selections with their totals; recomputes when the target bitrate moves,
  // not on every selection change.
  const smartSets = useMemo(() => {
    const above = new Set(aboveTarget?.file_ids);
    const pct = aboveTarget?.same_codec_headroom_pct;
    const near = pct ? `within ${pct}% of it` : "close to it";
    const set = (id: string, label: string, hint: string, pick: (f: AudioFile) => boolean) => {
      const matching = free.filter(pick);
      return {
        id,
        label,
        hint,
        ids: matching.map((f) => f.id),
        count: matching.length,
        bytes: matching.reduce((s, f) => s + f.size, 0),
        estBytes: matching.reduce((s, f) => s + estimate(f), 0),
      };
    };
    const codecLabel = codecs.find((c) => c.id === codec)?.label ?? codec.toUpperCase();
    return [
      set(
        "codec",
        `not ${codecLabel}`,
        `Files not already encoded as ${codecLabel}. Any already at or below the ${bitrate}k target are skipped when you compress`,
        (f) => f.codec_name?.toLowerCase() !== codec,
      ),
      set(
        "bitrate",
        `above ${bitrate}k`,
        `Files above the ${bitrate}k target. A ${codec} file already ${near} is left out: re-encoding it would only lose quality`,
        (f) => above.has(f.id),
      ),
      set("big", "over 50 MB", "Files larger than 50 MB", (f) => f.size > 50 * 1024 ** 2),
    ];
  }, [free, bitrate, codecs, codec, aboveTarget, estimate]);
  const smartOptions: SmartSelectOption[] = smartSets.map(({ ids, ...s }) => ({
    ...s,
    active: ids.length > 0 && ids.length === selected.size && ids.every((id) => selected.has(id)),
    onSelect: () => mode.pick(ids),
  }));

  const undo = useUndoJobFile("audio");
  const handleStart = async () => {
    if (selectedFiles.length === 0) return;
    const ids = selectedFiles.map((f) => f.id);
    if (await jobs.queue(() => audioCompressApi.start(settings.request(ids)))) mode.stop();
  };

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
      {sortHeader("Estimated", "estimated", "w-16 justify-end shrink-0")}
    </FileListHeader>
  );

  const atTarget = new Set(selectedFiles.filter((f) => skips.has(f.id)).map((f) => f.id));
  const codecLabel = codecs.find((c) => c.id === codec)?.label ?? codec.toUpperCase();
  const actions = (
    <ActionRow
      count={selected.size}
      bytes={picked.size}
      summary={<AudioSelectionEstimate {...picked} />}
      selecting={mode.selecting}
      onStart={mode.start}
      onStop={mode.stop}
      onAll={() => mode.pick(orderedIds)}
      onNone={selectNone}
      onInvert={() => mode.pick(orderedIds.filter((id) => !selected.has(id)))}
      allDisabled={free.length === 0 || selected.size === free.length}
      onSmart={() => setSmartOpen(true)}
      skip={
        atTarget.size > 0
          ? {
              count: atTarget.size,
              what: "at target",
              why: "Already at the target: left as it is",
              onSkip: () =>
                setSelected((prev) => new Set([...prev].filter((id) => !atTarget.has(id)))),
            }
          : null
      }
      notice={<PageJobNotes jobs={jobs} />}
      options={{
        value: `${codecLabel} · ${bitrate}k`,
        onOpen: () => drawer.setOpen(true),
        hidden: drawer.docked && drawer.open,
      }}
    >
      <Button
        size="sm"
        onClick={() => void handleStart()}
        disabled={selected.size === 0 || jobs.starting}
        className="pointer-coarse:h-11"
      >
        {jobs.starting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Zap className="h-4 w-4" />}
        {startLabel(selected.size, jobs.anyActive)}
      </Button>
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
        options={smartOptions}
        rows={free}
        registry={audioFields}
        estimate={estimate}
        hasSelection={selected.size > 0}
        onSelect={(ids, add) => mode.pick(add ? [...selected, ...ids] : ids)}
      />

      <TooltipProvider delayDuration={150}>
        <DrawerPage
          drawer={drawer}
          title="Encoding options"
          description="Codec and bitrate — with a live size estimate for the selection."
          settings={<AudioCompressOptions settings={settings} drawer={drawer} />}
          footer={shown && <AudioCompressTotals view={totalOf(shown)} selected={picked} />}
        >
          <div className="space-y-6">
            <div>
              <PageTitle>Compress</PageTitle>
              <p className="text-sm text-muted-foreground mt-1">
                Re-encode audio files to a smaller lossy codec. Originals saved to{" "}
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
              {!shown ? (
                <ListSkeleton />
              ) : shown.length === 0 ? (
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
                  items={shown}
                  scrollElement={scroller}
                  selected={selected}
                  selecting={mode.selecting}
                  jobs={{ onUndo: undo }}
                  onToggle={mode.toggle}
                  onPlay={setPlaying}
                  marquee={mode.marqueeProps}
                  listHeader={listHeader}
                  trailing={(f) => (
                    <span
                      className="text-xs shrink-0 w-16 text-right font-mono whitespace-nowrap text-muted-foreground stacked:before:content-['→_']"
                      title={skips.has(f.id) ? "Already at the target: left as it is" : undefined}
                    >
                      {skips.has(f.id) ? "skip" : formatSize(estimate(f))}
                    </span>
                  )}
                />
              )}
            </ShellBody>
          </div>
        </DrawerPage>
      </TooltipProvider>
    </div>
  );
}
