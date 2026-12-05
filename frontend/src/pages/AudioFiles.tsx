import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Film } from "lucide-react";
import { SortDirButton } from "@/components/SortDir";
import { EmptyState, NoLibrariesState } from "@/components/EmptyState";
import { QueryError } from "@/components/QueryError";
import { ListSkeleton } from "@/components/Skeletons";
import { audioFilesApi, audioLibrariesApi, qk } from "@/lib/api";
import type { AudioFile } from "@/types/audio";
import { VideoPlayerModal } from "@/components/VideoPlayerModal";
import { PageGrid } from "@/components/PageGrid";
import { LibraryBar } from "@/components/LibraryBar";
import { FileListHeader, FileListRow, type SortDir } from "@/components/FileSelectGrid";
import { applySortDir } from "@/lib/fileGrid";
import { createdAtSeconds } from "@/lib/fileFieldFactories";
import { useSort } from "@/hooks/useSort";
import { useIsDesktop } from "@/hooks/useIsDesktop";
import { useLiveFiles } from "@/hooks/useLiveFiles";
import { formatSize, formatDuration, formatBitrate, formatUnixDate } from "@/lib/format";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PageTitle } from "@/components/PageTitle";

// ─── List row ────────────────────────────────────────────────────────────────

function AudioFileColumns({ file }: { file: AudioFile }) {
  return (
    <>
      <span className="w-16 shrink-0 text-right tabular-nums text-xs text-muted-foreground font-mono">
        {file.codec_name ? file.codec_name.toUpperCase() : "—"}
      </span>
      <span className="w-16 shrink-0 text-right tabular-nums text-xs text-muted-foreground font-mono">
        {formatDuration(file.duration)}
      </span>
      <span className="w-20 shrink-0 text-right tabular-nums text-xs text-muted-foreground font-mono">
        {file.bitrate ? formatBitrate(file.bitrate) : "—"}
      </span>
      {/* Stacked, no header stands over a date to say which one it is. */}
      <span className="w-24 shrink-0 text-right tabular-nums text-xs text-muted-foreground font-mono stacked:before:content-['content:_']">
        {formatUnixDate(file.file_date)}
      </span>
      <span className="w-24 shrink-0 text-right tabular-nums text-xs text-muted-foreground font-mono stacked:before:content-['modified:_']">
        {formatUnixDate(file.file_mtime)}
      </span>
      <span className="w-16 shrink-0 text-right tabular-nums text-xs text-muted-foreground">
        {formatSize(file.size)}
      </span>
    </>
  );
}

function AudioFileListHeader() {
  return (
    <FileListHeader
      selectable={false}
      className="py-2 bg-muted/40 text-xs text-muted-foreground uppercase tracking-wider rounded-t-lg"
    >
      <div className="flex-1">Filename</div>
      <div className="w-16 shrink-0 text-right">Codec</div>
      <div className="w-16 shrink-0 text-right">Duration</div>
      <div className="w-20 shrink-0 text-right">Bitrate</div>
      <div className="w-24 shrink-0 text-right">Content date</div>
      <div className="w-24 shrink-0 text-right">Date modified</div>
      <div className="w-16 shrink-0 text-right">Size</div>
    </FileListHeader>
  );
}

// ─── Sorting ─────────────────────────────────────────────────────────────────

type SortKey =
  "filename" | "size" | "duration" | "bitrate" | "file_date" | "created_at" | "file_mtime";

const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: "filename", label: "Filename" },
  { value: "size", label: "Size" },
  { value: "duration", label: "Duration" },
  { value: "bitrate", label: "Bitrate" },
  { value: "file_date", label: "Content date" },
  { value: "created_at", label: "Added to library" },
  { value: "file_mtime", label: "Date modified" },
];

function sortAudioFiles(files: AudioFile[], key: SortKey, dir: SortDir): AudioFile[] {
  const sorted = [...files].sort((a, b) => {
    let va: number | string, vb: number | string;
    switch (key) {
      case "filename":
        va = a.filename.toLowerCase();
        vb = b.filename.toLowerCase();
        break;
      case "size":
        va = a.size;
        vb = b.size;
        break;
      case "duration":
        va = a.duration ?? 0;
        vb = b.duration ?? 0;
        break;
      case "bitrate":
        va = a.bitrate ?? 0;
        vb = b.bitrate ?? 0;
        break;
      case "file_date":
        va = a.file_date ?? 0;
        vb = b.file_date ?? 0;
        break;
      case "created_at":
        va = createdAtSeconds(a);
        vb = createdAtSeconds(b);
        break;
      case "file_mtime":
        va = a.file_mtime ?? 0;
        vb = b.file_mtime ?? 0;
        break;
    }
    return va < vb ? -1 : va > vb ? 1 : 0;
  });
  return applySortDir(sorted, dir);
}

// ─── Page ────────────────────────────────────────────────────────────────────

export function AudioFiles() {
  const qc = useQueryClient();
  const [libraryId, setLibraryId] = useState<number | null>(null);
  const { sortKey, setSortKey, sortDir, setSortDir } = useSort<SortKey>("filename");
  // On a phone the two labelled dates take a third line, so a row is taller.
  const isDesktop = useIsDesktop();
  const [playing, setPlaying] = useState<AudioFile | null>(null);

  const { data: libraries = [] } = useQuery({
    queryKey: qk.audioLibraries(),
    queryFn: () => audioLibrariesApi.listLibraries(),
  });

  useEffect(() => {
    if (libraryId == null && libraries.length > 0) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setLibraryId(libraries[0]!.id);
    }
  }, [libraries, libraryId]);

  const {
    data: files = null,
    isLoading: loading,
    error: filesError,
    refetch: refetchFiles,
  } = useQuery({
    queryKey: qk.audioFiles(libraryId ?? -1),
    queryFn: () => audioFilesApi.list(libraryId as number),
    enabled: libraryId != null,
  });

  useLiveFiles("audio", libraryId, () => {
    if (libraryId != null) qc.invalidateQueries({ queryKey: qk.audioFiles(libraryId) });
  });

  const sortedFiles = useMemo(
    () => (files ? sortAudioFiles(files, sortKey, sortDir) : []),
    [files, sortKey, sortDir],
  );

  return (
    <div className="p-4 md:p-8 space-y-6 md:h-full flex flex-col">
      <div className="shrink-0">
        <PageTitle>Files</PageTitle>
        <p className="text-sm text-muted-foreground mt-1">
          Browse and play the audio files in this library.
        </p>
      </div>

      <LibraryBar libraries={libraries} libraryId={libraryId} onLibraryChange={setLibraryId} />

      {/* As on Files: in a narrow column the sort stretches across its line. */}
      <div className="@container shrink-0">
        <div className="flex items-center gap-1 justify-end">
          <Select value={sortKey} onValueChange={(v) => setSortKey(v as SortKey)}>
            <SelectTrigger className="h-8 w-36 text-xs @max-3xl:grow">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SORT_OPTIONS.map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <SortDirButton
            dir={sortDir}
            onToggle={() => setSortDir((d) => (d === "asc" ? "desc" : "asc"))}
          />
        </div>
      </div>

      <div className="flex-1 min-h-0">
        {libraryId == null ? (
          libraries.length === 0 ? (
            <NoLibrariesState kind="audio" />
          ) : (
            <EmptyState icon={Film} title="Select a library" />
          )
        ) : loading ? (
          <ListSkeleton />
        ) : filesError ? (
          <QueryError error={filesError} onRetry={() => void refetchFiles()} />
        ) : sortedFiles.length === 0 ? (
          <EmptyState
            icon={Film}
            title="No files found"
            description="Add a library and run a scan to populate this view."
          />
        ) : (
          <div className="md:h-full flex flex-col gap-3">
            <div className="flex-1 min-h-0 flex flex-col rounded-lg border border-border overflow-hidden">
              <AudioFileListHeader />
              <div className="flex-1 min-h-0">
                <PageGrid
                  items={sortedFiles}
                  getKey={(f) => f.id}
                  mode="list"
                  itemHeight={54}
                  dynamicHeight
                  resetKey={`${libraryId}-${sortKey}-${sortDir}`}
                  renderItem={(f) => (
                    <FileListRow
                      file={f}
                      selectable={false}
                      clickAction="play"
                      selected={false}
                      onToggle={() => {}}
                      onPlay={() => setPlaying(f)}
                      columns={<AudioFileColumns file={f} />}
                      className={isDesktop ? undefined : "stacked:h-15"}
                    />
                  )}
                />
              </div>
            </div>
          </div>
        )}
      </div>

      {playing && (
        <VideoPlayerModal
          file={playing}
          streamUrl={audioFilesApi.streamUrl(playing.id)}
          isAudio
          onClose={() => setPlaying(null)}
        />
      )}
    </div>
  );
}
