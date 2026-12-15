import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import type { SortDir } from "@/components/FileSelectGrid";
import { useLibraryBrowse } from "@/hooks/useLibraryBrowse";
import { api, qk } from "@/lib/api";
import { folderView } from "@/lib/libraryScope";
import {
  searchVideoItems,
  sortVideoItems,
  toVideoItem,
  type VideoItem,
  type VideoSortKey,
} from "@/lib/videoRows";

/**
 * Everything the Video Files page reads: the library folders that hold videos, the open one, its
 * catalogue rows cut to the open folder and scope, and the files searched and sorted.
 * `view` is undefined while the catalogue loads.
 */
export function useVideoFiles(
  search: string,
  sortBy: VideoSortKey,
  sortDir: SortDir,
  matches: (item: VideoItem) => boolean,
) {
  const foldersQ = useQuery({
    queryKey: qk.libraryFolders(),
    queryFn: () => api.getLibraryFolders(),
  });
  const librariesQ = useQuery({ queryKey: qk.libraries(), queryFn: () => api.getLibraries() });

  const folders = useMemo(
    () => foldersQ.data?.filter((f) => f.libraries.some((l) => l.kind === "video")),
    [foldersQ.data],
  );
  const browse = useLibraryBrowse(
    "video-files",
    "video",
    useMemo(() => folders?.map((f) => f.id), [folders]),
  );
  const current = folders?.find((f) => f.id === browse.library) ?? null;
  const videoLibraryId = current?.libraries.find((l) => l.kind === "video")?.id ?? null;

  const cards = useMemo(() => {
    const counts = new Map(librariesQ.data?.map((l) => [l.id, l.file_count]));
    return (folders ?? []).map((f) => ({
      id: f.id,
      name: f.name,
      path: f.path,
      files: f.libraries.reduce(
        (sum, l) => sum + (l.kind === "video" ? (counts.get(l.id) ?? 0) : 0),
        0,
      ),
    }));
  }, [folders, librariesQ.data]);

  const rows = browse.catalogue.data;
  const view = useMemo(
    () => (rows ? folderView(rows, browse.folder, browse.scope) : undefined),
    [rows, browse.folder, browse.scope],
  );
  const root = librariesQ.data?.find((l) => l.id === videoLibraryId)?.path;
  const items = useMemo(() => {
    if (!view || root === undefined) return [];
    const all = view.files.map((r) => toVideoItem(r, root)).filter(matches);
    return sortVideoItems(searchVideoItems(all, search), sortBy, sortDir);
  }, [view, root, search, sortBy, sortDir, matches]);

  return { foldersQ, folders, cards, current, browse, view, items, videoLibraryId };
}
