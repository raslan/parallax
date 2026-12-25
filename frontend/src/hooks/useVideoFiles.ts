import { useMemo } from "react";
import type { SortDir } from "@/components/FileSelectGrid";
import { useShellVideoFiles } from "@/hooks/useShellFiles";
import { searchByName, sortByValue } from "@/lib/fileRows";
import type { FileSort } from "@/lib/fileSort";
import { videoSortValue } from "@/lib/videoRows";
import type { VideoFile } from "@/types/file";

/**
 * Everything the Video Files page reads: the library folders that hold videos, the open one, its
 * catalogue rows cut to the open folder and scope, and the files searched and sorted.
 * `view` is undefined while the catalogue loads.
 */
export function useVideoFiles(
  pageKey: string,
  search: string,
  sortBy: FileSort,
  sortDir: SortDir,
  matches: (item: VideoFile) => boolean,
) {
  const { shell, browse, view, libraryId, files } = useShellVideoFiles(pageKey);

  const items = useMemo(() => {
    if (!files) return [];
    return sortByValue(
      searchByName(files.filter(matches), search),
      (f) => videoSortValue(f, sortBy),
      sortDir,
    );
  }, [files, search, sortBy, sortDir, matches]);

  return { shell, browse, view, items, loading: !files, videoLibraryId: libraryId };
}
