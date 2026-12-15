import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AudioLines, Zap, Loader2, SearchX, TrendingDown } from "lucide-react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { EmptyState } from "@/components/EmptyState";
import { PageTitle } from "@/components/PageTitle";
import { SelectionBar, SelectionResultLead } from "@/components/SelectionBar";
import { ListSkeleton } from "@/components/Skeletons";
import { SmartSelect, type SmartSelectOption } from "@/components/SmartSelect";
import { TapHint } from "@/components/TapHint";
import { VideoPlayerModal } from "@/components/VideoPlayerModal";
import { AudioEstimatePanel } from "@/components/audio-compress/AudioEstimatePanel";
import { ShellBody } from "@/components/browse/ShellBody";
import { BulkJobProgress } from "@/components/compress/BulkJobProgress";
import { AudioFileBrowser } from "@/components/files/AudioFileBrowser";
import { ColHeader, FileListHeader, type SortDir } from "@/components/FileSelectGrid";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { useBulkJob } from "@/hooks/useBulkJob";
import { useGridSize } from "@/hooks/useGridSize";
import { useLiveCatalogue } from "@/hooks/useLiveCatalogue";
import { useQueryBuilder } from "@/hooks/useQueryBuilder";
import { useScrollParent } from "@/hooks/useScrollParent";
import { useListSelection } from "@/hooks/useSelection";
import { useShellAudioFiles } from "@/hooks/useShellFiles";
import { useShellSort } from "@/hooks/useSort";
import { audioCompressApi, audioFilesApi, qk } from "@/lib/api";
import { audioCompressDoneLabel, estimateAudioSize } from "@/lib/audioCompress";
import { audioFields } from "@/lib/audioFields";
import { searchByName, sortByValue } from "@/lib/fileRows";
import { formatSize } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { AudioFile } from "@/types/audio";

type SortKey = "filename" | "codec" | "duration" | "size" | "estimated";

const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: "filename", label: "Name" },
  { value: "codec", label: "Codec" },
  { value: "duration", label: "Duration" },
  { value: "size", label: "Size" },
  { value: "estimated", label: "Estimated" },
];

function sortFiles(
  files: AudioFile[],
  key: SortKey,
  dir: SortDir,
  estimate: (f: AudioFile) => number,
): AudioFile[] {
  return sortByValue(
    files,
    (f) => {
      if (key === "codec") return f.codec_name;
      if (key === "estimated") return estimate(f);
      return f[key];
    },
    dir,
  );
}

export function AudioCompress() {
  const queryClient = useQueryClient();
  const [scroller, pageRef] = useScrollParent();
  const builder = useQueryBuilder(audioFields);
  const { evaluate } = builder;
  const { shell, libraryId, files } = useShellAudioFiles("audio-compress");

  const [codec, setCodec] = useState("opus");
  const [bitrate, setBitrate] = useState(128);
  const [keepOriginal, setKeepOriginal] = useState(true);
  const [m4a, setM4a] = useState(false);

  const sort = useShellSort(SORT_OPTIONS, "filename");
  const { sortKey, sortDir } = sort;
  const [playing, setPlaying] = useState<AudioFile | null>(null);
  const [search, setSearch] = useState("");
  // Folders only: audio files have no thumbnails, so they are always a list.
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [gridSize, setGridSize] = useGridSize(200);

  const { data: codecs = [] } = useQuery({
    queryKey: qk.audioCompressCodecs(),
    queryFn: () => audioCompressApi.codecs(),
  });

  // Seed codec + bitrate from the codec list once (prefers opus).
  const codecSeeded = useRef(false);
  useEffect(() => {
    if (codecs.length === 0 || codecSeeded.current) return;
    codecSeeded.current = true;
    const first = codecs.find((c) => c.id === "opus") ?? codecs[0]!;
    setCodec(first.id);
    setBitrate(first.bitrate_default);
  }, [codecs]);

  // A file added, removed or changed in the open library: read its rows again.
  useLiveCatalogue("audio", libraryId);

  const handleCodecChange = (id: string) => {
    setCodec(id);
    const def = codecs.find((c) => c.id === id)?.bitrate_default ?? bitrate;
    setBitrate(def);
  };

  // What a run at these settings would do with each file: the server applies the skip rule.
  const targetKbps = useDebouncedValue(bitrate, 300);
  const { data: aboveTarget } = useQuery({
    queryKey: qk.audioAboveTarget(libraryId ?? -1, codec, targetKbps),
    queryFn: () => audioCompressApi.aboveTarget(libraryId as number, codec, targetKbps),
    enabled: libraryId != null,
    placeholderData: keepPreviousData,
  });
  const skips = useMemo(() => new Set(aboveTarget?.skip_ids), [aboveTarget]);
  const estimate = useCallback(
    (f: AudioFile) => (skips.has(f.id) ? f.size : estimateAudioSize(f.duration, bitrate)),
    [skips, bitrate],
  );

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
            estimate,
          )
        : null,
    [files, evaluate, search, sortKey, sortDir, estimate],
  );
  const { selected, toggle, selectAll, selectNone, orderedIds, selectedFiles, marqueeProps } =
    useListSelection(filteredFiles);

  const sizeOf = (list: AudioFile[]) => list.reduce((s, f) => s + f.size, 0);
  const estimateOf = (list: AudioFile[]) => list.reduce((s, f) => s + estimate(f), 0);
  const currentBytes = sizeOf(selectedFiles);
  const estimatedBytes = estimateOf(selectedFiles);

  // Quick selections with their totals; recomputes when the target bitrate moves,
  // not on every selection change.
  const smartSets = useMemo(() => {
    const above = new Set(aboveTarget?.file_ids);
    const pct = aboveTarget?.same_codec_headroom_pct;
    const near = pct ? `within ${pct}% of it` : "close to it";
    const all = filteredFiles ?? [];
    const set = (id: string, label: string, hint: string, pick: (f: AudioFile) => boolean) => {
      const picked = all.filter(pick);
      return {
        id,
        label,
        hint,
        ids: picked.map((f) => f.id),
        count: picked.length,
        bytes: picked.reduce((s, f) => s + f.size, 0),
        estBytes: picked.reduce((s, f) => s + estimate(f), 0),
      };
    };
    return [
      set(
        "bitrate",
        `above ${bitrate}k`,
        `Files above the ${bitrate}k target. A ${codec} file already ${near} is left out: re-encoding it would only lose quality`,
        (f) => above.has(f.id),
      ),
      set("big", "over 50 MB", "Files larger than 50 MB", (f) => f.size > 50 * 1024 ** 2),
    ];
  }, [filteredFiles, bitrate, codec, aboveTarget, estimate]);
  const smartOptions: SmartSelectOption[] = smartSets.map(({ ids, ...s }) => ({
    ...s,
    active: ids.length > 0 && ids.length === selected.size && ids.every((id) => selected.has(id)),
    onSelect: () => selectAll(ids),
  }));

  const bulk = useBulkJob("audio_compress", (done) => {
    if (done.status === "completed") {
      void queryClient.invalidateQueries({ queryKey: ["catalogue"] });
      void queryClient.invalidateQueries({ queryKey: ["audio-files"] });
    }
  });

  const handleStart = () => {
    if (selectedFiles.length === 0) return;
    void bulk.launch(() =>
      audioCompressApi.start({
        file_ids: selectedFiles.map((f) => f.id),
        codec,
        bitrate,
        keep_original: keepOriginal,
        m4a: codec === "opus" && m4a,
      }),
    );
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
      {sortHeader("Current", "size", "w-16 justify-end shrink-0")}
      {sortHeader("Estimated", "estimated", "w-16 justify-end shrink-0")}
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
      ) : (
        <div className="space-y-3">
          <SmartSelect options={smartOptions} />
          {filteredFiles.length === 0 ? (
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
              onToggle={toggle}
              onPlay={setPlaying}
              marquee={marqueeProps}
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
        </div>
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
        <PageTitle>Compress</PageTitle>
        <p className="text-sm text-muted-foreground mt-1">
          Re-encode audio files to a smaller lossy codec. Originals saved to{" "}
          <code className="font-mono text-xs">_originals/</code> when enabled.
        </p>
      </div>

      <AudioEstimatePanel
        codecs={codecs}
        codec={codec}
        onCodecChange={handleCodecChange}
        bitrate={bitrate}
        onBitrateChange={setBitrate}
        keepOriginal={keepOriginal}
        onKeepOriginalChange={setKeepOriginal}
        m4a={m4a}
        onM4aChange={setM4a}
        selectedCount={selectedFiles.length}
        currentBytes={currentBytes}
        estimatedBytes={estimatedBytes}
        viewBytes={sizeOf(filteredFiles ?? [])}
        viewEstBytes={estimateOf(filteredFiles ?? [])}
      />

      <BulkJobProgress
        job={bulk}
        labels={{
          done: audioCompressDoneLabel(bulk.job?.settings),
          failed: "Compression failed",
          running: (file) => `Compressing: ${file}`,
        }}
      />

      {body}

      <SelectionBar
        count={selected.size}
        bytes={currentBytes}
        onClear={selectNone}
        onSelectAll={() => selectAll(orderedIds)}
        selectAllDisabled={selected.size === orderedIds.length}
        summary={
          <span className="flex items-center gap-2 text-sm">
            <SelectionResultLead />
            <span className="tabular-nums">{formatSize(estimatedBytes)}</span>
            <TapHint content="Estimate. The real size can differ." tooltip>
              <Badge
                variant="secondary"
                className={cn(
                  "touch-target font-mono text-xs",
                  estimatedBytes <= currentBytes
                    ? "text-green-400 bg-green-400/10"
                    : "text-red-400 bg-red-400/10",
                )}
              >
                <TrendingDown className="h-3 w-3 mr-1" />
                {estimatedBytes <= currentBytes ? "-" : "+"}
                {currentBytes > 0
                  ? Math.abs(Math.round(((currentBytes - estimatedBytes) / currentBytes) * 100))
                  : 0}
                %
              </Badge>
            </TapHint>
          </span>
        }
      >
        <Button size="sm" onClick={handleStart} disabled={bulk.isRunning || bulk.starting}>
          {bulk.starting ? (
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
