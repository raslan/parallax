import { useMemo, useState } from "react";
import { AudioLines } from "lucide-react";
import { EmptyState } from "@/components/EmptyState";
import { PageTitle } from "@/components/PageTitle";
import { SectionHeader } from "@/components/SectionHeader";
import { DeleteActionRow } from "@/components/files/DeleteActionRow";
import { ListSkeleton } from "@/components/Skeletons";
import { VideoPlayerModal } from "@/components/VideoPlayerModal";
import { AudioFileBrowser } from "@/components/files/AudioFileBrowser";
import { ShellBody } from "@/components/browse/ShellBody";
import { useDeleteAudioFiles } from "@/hooks/useDeleteAudioFiles";
import { useFolderOps } from "@/hooks/useFolderOps";
import { useGridSize } from "@/hooks/useGridSize";
import { useLiveCatalogue } from "@/hooks/useLiveCatalogue";
import { useShellPlace } from "@/hooks/useShellPlace";
import { useScrollParent } from "@/hooks/useScrollParent";
import { useBusyIds } from "@/hooks/useBusyIds";
import { useUndoJobFile } from "@/hooks/useUndoJobFile";
import { useListSelection } from "@/hooks/useSelection";
import { useSelectMode } from "@/hooks/useSelectMode";
import { useShellSort } from "@/hooks/useSort";
import { useShellAudioFiles } from "@/hooks/useShellFiles";
import { audioFilesApi } from "@/lib/api";
import { audioFields } from "@/lib/audioFields";
import { audioSortValue } from "@/lib/audioRows";
import { searchByName, sortByValue } from "@/lib/fileRows";
import { AUDIO_SORTS } from "@/lib/fileSort";
import type { AudioFile } from "@/types/audio";

export function AudioFiles() {
  const sort = useShellSort("audio", AUDIO_SORTS);
  const { sortKey, sortDir } = sort;
  // Folders only: audio files have no thumbnails, so they are always a list.
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [gridSize, setGridSize] = useGridSize(180);
  const [playing, setPlaying] = useState<AudioFile | null>(null);
  const [scroller, pageRef] = useScrollParent();
  const { builder, search, setSearch } = useShellPlace("audio", audioFields);
  const { evaluate } = builder;
  const { shell, libraryId, files } = useShellAudioFiles();
  const items = useMemo(
    () =>
      sortByValue(
        searchByName(
          (files ?? []).filter((f) => evaluate(f)),
          search,
        ),
        (f) => audioSortValue(f, sortKey),
        sortDir,
      ),
    [files, evaluate, search, sortKey, sortDir],
  );

  const folderOps = useFolderOps(shell.current);

  // A file added, removed or changed in the open library: read its rows again.
  useLiveCatalogue("audio", libraryId);

  const selection = useListSelection(items);
  const busy = useBusyIds("audio");
  const mode = useSelectMode(selection, { busy });
  const undo = useUndoJobFile("audio");

  const { deleting, deleteFiles } = useDeleteAudioFiles(items);

  const actions = (
    <DeleteActionRow
      noun="file"
      items={items}
      busy={busy}
      selection={selection}
      mode={mode}
      deleting={deleting}
      onDelete={deleteFiles}
      registry={audioFields}
    />
  );

  return (
    <div ref={pageRef} className="p-4 md:p-8 space-y-6">
      <div>
        <PageTitle>Files</PageTitle>
        <p className="text-sm text-muted-foreground mt-1">
          Browse, filter and tidy your audio files.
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
        folderActions={folderOps}
        actions={actions}
      >
        {!files ? (
          <ListSkeleton />
        ) : files.length > 0 && items.length === 0 ? (
          <EmptyState
            icon={AudioLines}
            title="No files found"
            description="No files match your filters."
            size="sm"
          />
        ) : (
          items.length > 0 && (
            <div className="space-y-3">
              <SectionHeader>Files · {items.length.toLocaleString()}</SectionHeader>
              <AudioFileBrowser
                items={items}
                sort={sort}
                scrollElement={scroller}
                selected={selection.selected}
                selecting={mode.selecting}
                jobs={{ onUndo: undo }}
                onToggle={mode.toggle}
                onPlay={setPlaying}
                onDelete={(f) => void deleteFiles(new Set([f.id]))}
                marquee={mode.marqueeProps}
              />
            </div>
          )
        )}
      </ShellBody>

      {playing && (
        <VideoPlayerModal
          catalogue="audio"
          file={playing}
          streamUrl={audioFilesApi.streamUrl(playing.id)}
          isAudio
          onClose={() => setPlaying(null)}
        />
      )}
    </div>
  );
}
