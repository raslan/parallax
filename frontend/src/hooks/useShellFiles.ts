import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLibraryBrowse } from "@/hooks/useLibraryBrowse";
import { useSort } from "@/hooks/useSort";
import type { FolderSortKey } from "@/lib/organizeSort";
import { api, qk } from "@/lib/api";
import { folderView } from "@/lib/libraryScope";
import { catalogueToVideoFile, heavyById } from "@/lib/videoFile";
import type { CatalogueKind, HeavyField } from "@/types/catalogue";

/**
 * What every page on the browse shell reads: the library folders that hold `kind`, the open one,
 * its catalogue rows cut to the open folder and scope (`view`, undefined while they load), and the
 * library id and root path of that kind inside the open folder.
 */
export function useShellFiles(pageKey: string, kind: CatalogueKind) {
  const foldersQ = useQuery({
    queryKey: qk.libraryFolders(),
    queryFn: () => api.getLibraryFolders(),
  });
  const librariesQ = useQuery({ queryKey: qk.libraries(), queryFn: () => api.getLibraries() });

  const folders = useMemo(
    () => foldersQ.data?.filter((f) => f.libraries.some((l) => l.kind === kind)),
    [foldersQ.data, kind],
  );
  const browse = useLibraryBrowse(
    pageKey,
    kind,
    useMemo(() => folders?.map((f) => f.id), [folders]),
  );
  const current = folders?.find((f) => f.id === browse.library) ?? null;
  const libraryId = current?.libraries.find((l) => l.kind === kind)?.id ?? null;
  const root = librariesQ.data?.find((l) => l.id === libraryId)?.path;

  const cards = useMemo(() => {
    const counts = new Map(librariesQ.data?.map((l) => [l.id, l.file_count]));
    return (folders ?? []).map((f) => ({
      id: f.id,
      name: f.name,
      path: f.path,
      files: f.libraries.reduce(
        (sum, l) => sum + (l.kind === kind ? (counts.get(l.id) ?? 0) : 0),
        0,
      ),
    }));
  }, [folders, librariesQ.data, kind]);

  const rows = browse.catalogue.data;
  const view = useMemo(
    () => (rows ? folderView(rows, browse.folder, browse.scope) : undefined),
    [rows, browse.folder, browse.scope],
  );

  const folderSort = useSort<FolderSortKey>("name");

  return { foldersQ, folders, cards, current, browse, view, libraryId, root, folderSort };
}

const NO_HEAVY: HeavyField[] = [];

/**
 * The shell's video files in the shape the video pages read.
 * `heavy` names the page-specific values to fetch for the whole library and join in by id.
 */
export function useShellVideoFiles(pageKey: string, heavy: HeavyField[] = NO_HEAVY) {
  const shell = useShellFiles(pageKey, "video");
  const folderId = shell.browse.library;
  const heavyQ = useQuery({
    queryKey: qk.catalogueHeavy(folderId ?? 0, "video", heavy),
    queryFn: () => api.getCatalogueHeavy(folderId ?? 0, "video", heavy),
    enabled: folderId !== null && heavy.length > 0,
  });

  const { view, root } = shell;
  const files = useMemo(() => {
    if (!view || root === undefined) return undefined;
    const joined = heavyById(heavyQ.data);
    return view.files.map((r) => catalogueToVideoFile(r, root, joined.get(r.id)));
  }, [view, root, heavyQ.data]);

  return { ...shell, shell, files, heavyQ };
}
