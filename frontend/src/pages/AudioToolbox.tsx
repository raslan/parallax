import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AudioLines, Wrench, Loader2, SearchX } from "lucide-react";
import { EmptyState } from "@/components/EmptyState";
import { PageTitle } from "@/components/PageTitle";
import { KeepOriginalsToggle } from "@/components/KeepOriginalsToggle";
import { SelectionBar } from "@/components/SelectionBar";
import { ListSkeleton } from "@/components/Skeletons";
import { TapHint } from "@/components/TapHint";
import { VideoPlayerModal } from "@/components/VideoPlayerModal";
import {
  AudioToolboxFixChips,
  type AudioFixKey,
  type AudioFixValues,
} from "@/components/audio-toolbox/AudioToolboxFixChips";
import { ShellBody } from "@/components/browse/ShellBody";
import { BulkJobProgress } from "@/components/compress/BulkJobProgress";
import { AudioFileBrowser } from "@/components/files/AudioFileBrowser";
import { ColHeader, FileListHeader, type SortDir } from "@/components/FileSelectGrid";
import { Button } from "@/components/ui/button";
import { useBulkJob } from "@/hooks/useBulkJob";
import { useGridSize } from "@/hooks/useGridSize";
import { useLiveCatalogue } from "@/hooks/useLiveCatalogue";
import { useQueryBuilder } from "@/hooks/useQueryBuilder";
import { useScrollParent } from "@/hooks/useScrollParent";
import { useListSelection } from "@/hooks/useSelection";
import { useShellAudioFiles } from "@/hooks/useShellFiles";
import { useShellSort } from "@/hooks/useSort";
import { audioFilesApi, audioToolboxApi } from "@/lib/api";
import type { AudioToolboxStartBody } from "@/lib/api/audioToolbox";
import { audioFields } from "@/lib/audioFields";
import { searchByName, sortByValue } from "@/lib/fileRows";
import { sumSizeOf } from "@/lib/format";
import type { AudioFile } from "@/types/audio";

type SortKey = "filename" | "codec" | "duration" | "size";

const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: "filename", label: "Name" },
  { value: "codec", label: "Codec" },
  { value: "duration", label: "Duration" },
  { value: "size", label: "Size" },
];

const FIX_LABELS = {
  done: "Fix complete",
  failed: "Fix failed",
  running: (file: string) => `Fixing: ${file}`,
};

const AUDIO_FIX_DEFAULTS: AudioFixValues = {
  trimStart: 0,
  trimEnd: 0,
  channelOp: "mono",
};

function sortFiles(files: AudioFile[], key: SortKey, dir: SortDir): AudioFile[] {
  return sortByValue(files, (f) => (key === "codec" ? f.codec_name : f[key]), dir);
}

export function AudioToolbox() {
  const queryClient = useQueryClient();
  const [scroller, pageRef] = useScrollParent();
  const builder = useQueryBuilder(audioFields);
  const { evaluate } = builder;
  const { shell, libraryId, files } = useShellAudioFiles("audio-toolbox");

  const [activeFixes, setActiveFixes] = useState<Set<AudioFixKey>>(() => new Set());
  const [fixValues, setFixValues] = useState<AudioFixValues>(AUDIO_FIX_DEFAULTS);
  const [keepOriginal, setKeepOriginal] = useState(true);

  const addFix = (key: AudioFixKey) => setActiveFixes((s) => new Set(s).add(key));
  const removeFix = (key: AudioFixKey) =>
    setActiveFixes((s) => {
      const next = new Set(s);
      next.delete(key);
      return next;
    });

  const sort = useShellSort(SORT_OPTIONS, "filename");
  const { sortKey, sortDir } = sort;
  const [playing, setPlaying] = useState<AudioFile | null>(null);
  const [search, setSearch] = useState("");
  // Folders only: audio files have no thumbnails, so they are always a list.
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [gridSize, setGridSize] = useGridSize(200);

  // A file added, removed or changed in the open library: read its rows again.
  useLiveCatalogue("audio", libraryId);

  const filteredFiles = useMemo(
    () =>
      files
        ? sortFiles(
            searchByName(
              files.filter((f) => evaluate(f)),
              search,
            ),
            sortKey,
            sortDir,
          )
        : null,
    [files, evaluate, search, sortKey, sortDir],
  );
  const { selected, toggle, selectAll, selectNone, orderedIds, selectedFiles, marqueeProps } =
    useListSelection(filteredFiles);

  const job = useBulkJob("audio_toolbox", (done) => {
    if (done.status === "completed") {
      void queryClient.invalidateQueries({ queryKey: ["catalogue"] });
    }
  });

  const hasFix = activeFixes.size > 0;

  const handleStart = () => {
    if (selectedFiles.length === 0 || !hasFix) return;
    const body: AudioToolboxStartBody = {
      file_ids: selectedFiles.map((f) => f.id),
      trim_start: activeFixes.has("trim") ? fixValues.trimStart : 0,
      trim_end: activeFixes.has("trim") ? fixValues.trimEnd : 0,
      channel_op: activeFixes.has("channel") ? fixValues.channelOp : null,
      normalize: activeFixes.has("normalize"),
      to_m4a: activeFixes.has("m4a"),
      keep_original: keepOriginal,
    };
    void job.launch(() => audioToolboxApi.start(body));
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
      {sortHeader("Filename", "filename", "flex-1")}
      {sortHeader("Codec", "codec", "w-14 justify-end shrink-0")}
      {sortHeader("Duration", "duration", "w-14 justify-end shrink-0")}
      {sortHeader("Size", "size", "w-16 justify-end shrink-0")}
    </FileListHeader>
  );

  const body = (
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
    >
      {!filteredFiles ? (
        <ListSkeleton />
      ) : filteredFiles.length === 0 ? (
        <EmptyState
          icon={files && files.length > 0 ? SearchX : AudioLines}
          title="No files found"
          description={
            files && files.length > 0 ? "No files match your filters." : "No files in this folder."
          }
          size="sm"
        />
      ) : (
        <AudioFileBrowser
          items={filteredFiles}
          scrollElement={scroller}
          selected={selected}
          onToggle={toggle}
          onPlay={setPlaying}
          marquee={marqueeProps}
          listHeader={listHeader}
        />
      )}
    </ShellBody>
  );

  return (
    <div ref={pageRef} className="p-4 md:p-8 space-y-6">
      {playing && (
        <VideoPlayerModal
          file={playing}
          streamUrl={audioFilesApi.streamUrl(playing.id)}
          isAudio
          onClose={() => setPlaying(null)}
        />
      )}

      <div>
        <PageTitle>Toolbox</PageTitle>
        <p className="text-sm text-muted-foreground mt-1">
          Trim, fix channels, normalize loudness and repackage Opus to M4A — stack as many as you
          need, one job, one pass. Originals saved to{" "}
          <code className="font-mono text-xs">_originals/</code> when enabled.
        </p>
      </div>

      <div className="shrink-0 space-y-3">
        <div className="rounded-lg border bg-card px-4 py-3">
          <KeepOriginalsToggle checked={keepOriginal} onChange={setKeepOriginal} />
        </div>
        <div className="rounded-lg border bg-card p-4">
          <AudioToolboxFixChips
            active={activeFixes}
            values={fixValues}
            onAdd={addFix}
            onRemove={removeFix}
            onChange={(p) => setFixValues((v) => ({ ...v, ...p }))}
          />
        </div>
      </div>

      <BulkJobProgress job={job} labels={FIX_LABELS} />

      {body}

      <SelectionBar
        count={selected.size}
        bytes={sumSizeOf(filteredFiles ?? [], selected)}
        onClear={selectNone}
        onSelectAll={() => selectAll(orderedIds)}
        selectAllDisabled={selected.size === orderedIds.length}
      >
        <TapHint content={hasFix ? undefined : "Pick at least one fix"}>
          <Button
            size="sm"
            onClick={handleStart}
            disabled={!hasFix || job.isRunning || job.starting}
            title={!hasFix ? "Pick at least one fix" : undefined}
          >
            {job.starting ? (
              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
            ) : (
              <Wrench className="h-4 w-4 mr-2" />
            )}
            Fix
          </Button>
        </TapHint>
      </SelectionBar>
    </div>
  );
}
