import { useMemo, useState } from "react";
import { Film, Loader2, Trash2 } from "lucide-react";
import { EmptyState } from "@/components/EmptyState";
import { PageTitle } from "@/components/PageTitle";
import { SectionHeader } from "@/components/SectionHeader";
import { SelectionBar } from "@/components/SelectionBar";
import { GridSkeleton } from "@/components/Skeletons";
import { VideoPlayerModal } from "@/components/VideoPlayerModal";
import { VideoFileBrowser } from "@/components/files/VideoFileBrowser";
import { ShellBody } from "@/components/browse/ShellBody";
import { ScanMissingBar } from "@/components/browse/ScanMissingBar";
import { Button } from "@/components/ui/button";
import { useDeleteVideoFiles } from "@/hooks/useDeleteVideoFiles";
import { useGridSize } from "@/hooks/useGridSize";
import { useLiveCatalogue } from "@/hooks/useLiveCatalogue";
import { useQueryBuilder } from "@/hooks/useQueryBuilder";
import { useScrollParent } from "@/hooks/useScrollParent";
import { useDropHiddenPicks, useSelection, useSelectionOrder } from "@/hooks/useSelection";
import { useScanMissing } from "@/hooks/useScanMissing";
import { useVideoFiles } from "@/hooks/useVideoFiles";
import { api } from "@/lib/api";
import { countUnmeasured, scopeLabel } from "@/lib/unmeasured";
import { sumSizeOf } from "@/lib/format";
import { videoFields } from "@/lib/videoFields";
import { VIDEO_SORT_OPTIONS, type VideoSortKey } from "@/lib/videoRows";
import type { VideoFile } from "@/types/file";

export function Files() {
  const [sortBy, setSortBy] = useState<VideoSortKey>("filename");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [gridSize, setGridSize] = useGridSize(180);
  const [search, setSearch] = useState("");
  const [playing, setPlaying] = useState<VideoFile | null>(null);
  const [scroller, pageRef] = useScrollParent();
  const builder = useQueryBuilder(videoFields);
  const { shell, browse, view, items, videoLibraryId } = useVideoFiles(
    "video-files",
    search,
    sortBy,
    sortDir,
    builder.evaluate,
  );

  // A file added, removed or changed in the open library: read its rows again.
  useLiveCatalogue("video", videoLibraryId);

  const {
    selected: picked,
    setSelected,
    toggle,
    selectAll,
    selectNone,
    setOrder,
    marqueeProps,
  } = useSelection();
  const orderedIds = useMemo(() => items.map((f) => f.id), [items]);
  useSelectionOrder(setOrder, orderedIds);
  useDropHiddenPicks(setSelected, orderedIds);

  const { deleting, deletePicked } = useDeleteVideoFiles(items, picked, selectNone);
  const scanMissing = useScanMissing(shell.current?.libraries, browse.folder, browse.scope);

  const body = (
    <ShellBody
      shell={shell}
      scroller={scroller}
      icon={Film}
      layout={{ mode: viewMode, onMode: setViewMode, size: gridSize, onSize: setGridSize }}
      sort={{
        options: VIDEO_SORT_OPTIONS,
        key: sortBy,
        onKey: setSortBy,
        dir: sortDir,
        onDir: () => setSortDir((d) => (d === "asc" ? "desc" : "asc")),
      }}
      search={search}
      onSearch={setSearch}
      registry={videoFields}
      builder={builder}
    >
      {view && (
        <ScanMissingBar
          count={countUnmeasured(view.files, "phash")}
          what="a visual fingerprint"
          where={scopeLabel(browse.scope, browse.folder)}
          running={scanMissing.running}
          onScan={scanMissing.scan}
        />
      )}
      {!view ? (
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
              viewMode={viewMode}
              cardSize={gridSize}
              scrollElement={scroller}
              selected={picked}
              onToggle={toggle}
              onPlay={setPlaying}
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
        <p className="text-sm text-muted-foreground mt-1">
          Browse and manage video files across all libraries.
        </p>
      </div>

      {body}

      <SelectionBar count={picked.size} bytes={sumSizeOf(items, picked)} onClear={selectNone}>
        <Button
          variant="outline"
          size="sm"
          disabled={deleting || picked.size === items.length}
          onClick={() => selectAll(orderedIds)}
        >
          Select all
        </Button>
        <Button
          variant="destructive"
          size="sm"
          disabled={deleting}
          onClick={() => void deletePicked()}
        >
          {deleting ? (
            <>
              <Loader2 className="h-3.5 w-3.5 mr-2 animate-spin" />
              Deleting…
            </>
          ) : (
            <>
              <Trash2 className="h-3.5 w-3.5 mr-2" />
              Delete
            </>
          )}
        </Button>
      </SelectionBar>

      {playing && (
        <VideoPlayerModal
          file={playing}
          streamUrl={api.streamUrl(playing.id)}
          subtitleTracksUrl={api.subtitleTracksUrl(playing.id)}
          onClose={() => setPlaying(null)}
        />
      )}
    </div>
  );
}
