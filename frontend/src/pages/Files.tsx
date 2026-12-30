import { useState } from "react";
import { Film } from "lucide-react";
import { EmptyState } from "@/components/EmptyState";
import { PageTitle } from "@/components/PageTitle";
import { SectionHeader } from "@/components/SectionHeader";
import { DeleteSelectionBar } from "@/components/files/DeleteSelectionBar";
import { GridSkeleton } from "@/components/Skeletons";
import { VideoPlayerModal } from "@/components/VideoPlayerModal";
import { VideoFileBrowser } from "@/components/files/VideoFileBrowser";
import { ShellBody } from "@/components/browse/ShellBody";
import { useDeleteVideoFiles } from "@/hooks/useDeleteVideoFiles";
import { useFolderOps } from "@/hooks/useFolderOps";
import { useGridSize } from "@/hooks/useGridSize";
import { useLiveCatalogue } from "@/hooks/useLiveCatalogue";
import { useQueryBuilder } from "@/hooks/useQueryBuilder";
import { useScrollParent } from "@/hooks/useScrollParent";
import { useListSelection } from "@/hooks/useSelection";
import { useShellSort } from "@/hooks/useSort";
import { useVideoFiles } from "@/hooks/useVideoFiles";
import { api } from "@/lib/api";
import { sumSizeOf } from "@/lib/format";
import { VIDEO_SORTS } from "@/lib/fileSort";
import { videoFields } from "@/lib/videoFields";
import type { VideoFile } from "@/types/file";

export function Files() {
  const sort = useShellSort(VIDEO_SORTS);
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [gridSize, setGridSize] = useGridSize(180);
  const [search, setSearch] = useState("");
  const [playing, setPlaying] = useState<VideoFile | null>(null);
  const [scroller, pageRef] = useScrollParent();
  const builder = useQueryBuilder(videoFields);
  const { shell, view, items, loading, videoLibraryId } = useVideoFiles(
    "video-files",
    search,
    sort.sortKey,
    sort.sortDir,
    builder.evaluate,
  );

  const folderOps = useFolderOps(shell.current);

  // A file added, removed or changed in the open library: read its rows again.
  useLiveCatalogue("video", videoLibraryId);

  const {
    selected: picked,
    toggle,
    selectAll,
    selectNone,
    orderedIds,
    marqueeProps,
  } = useListSelection(items);

  const { deleting, deleteFiles } = useDeleteVideoFiles(items);
  const body = (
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
      folderActions={folderOps}
    >
      {!view || loading ? (
        <GridSkeleton />
      ) : view.files.length > 0 && items.length === 0 ? (
        <EmptyState
          icon={Film}
          title="No files found"
          description="No files match your filters."
          size="sm"
        />
      ) : (
        items.length > 0 && (
          <div className="space-y-3">
            <SectionHeader>Files · {items.length.toLocaleString()}</SectionHeader>
            <VideoFileBrowser
              items={items}
              sort={sort}
              viewMode={viewMode}
              cardSize={gridSize}
              scrollElement={scroller}
              selected={picked}
              onToggle={toggle}
              onPlay={setPlaying}
              onDelete={(f) => void deleteFiles(new Set([f.id]))}
              marquee={marqueeProps}
            />
          </div>
        )
      )}
    </ShellBody>
  );

  return (
    <div ref={pageRef} className="p-4 md:p-8 space-y-6">
      <div>
        <PageTitle>Files</PageTitle>
        <p className="text-sm text-muted-foreground mt-1">Browse, filter and tidy your videos.</p>
      </div>

      {body}

      <DeleteSelectionBar
        count={picked.size}
        total={items.length}
        bytes={sumSizeOf(items, picked)}
        deleting={deleting}
        onSelectAll={() => selectAll(orderedIds)}
        onDelete={() => void deleteFiles(picked)}
        onClear={selectNone}
      />

      {playing && (
        <VideoPlayerModal
          catalogue="video"
          file={playing}
          streamUrl={api.streamUrl(playing.id)}
          subtitleTracksUrl={api.subtitleTracksUrl(playing.id)}
          onClose={() => setPlaying(null)}
        />
      )}
    </div>
  );
}
