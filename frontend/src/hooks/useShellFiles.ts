import { useMemo } from "react";
import { skipToken, useQuery } from "@tanstack/react-query";
import { useLibraryBrowse } from "@/hooks/useLibraryBrowse";
import { sheetSort, useSort } from "@/hooks/useSort";
import { FOLDER_SORT_OPTIONS, folderSortDefaultDir, type FolderSortKey } from "@/lib/organizeSort";
import { api, audioLibrariesApi, imageApi, observatoryApi, qk } from "@/lib/api";
import { folderView } from "@/lib/libraryScope";
import { catalogueToAudioFile } from "@/lib/audioFile";
import { catalogueToImageFile } from "@/lib/imageFile";
import { catalogueToVideoFile, heavyById } from "@/lib/videoFile";
import type { CatalogueHeavy, CatalogueKind, CatalogueRow, HeavyField } from "@/types/catalogue";

/** Each kind's library list names its count differently. */
interface KindLibrary {
  id: number;
  path: string;
  file_count?: number;
  image_count?: number;
}

const LIBRARIES: Record<
  CatalogueKind,
  { key: () => readonly string[]; list: () => Promise<KindLibrary[]> }
> = {
  video: { key: qk.libraries, list: () => api.getLibraries() },
  image: { key: qk.imageLibraries, list: () => imageApi.listLibraries() },
  audio: { key: qk.audioLibraries, list: () => audioLibrariesApi.listLibraries() },
};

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
  const librariesQ = useQuery({
    queryKey: LIBRARIES[kind].key(),
    queryFn: LIBRARIES[kind].list,
  });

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
    const counts = new Map(librariesQ.data?.map((l) => [l.id, l.file_count ?? l.image_count ?? 0]));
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

  const sort = useSort<FolderSortKey>("name", folderSortDefaultDir);
  /** `control` is for the sheet, which offers it only where there are folders to sort. */
  const folderSort = {
    ...sort,
    control: view?.folders.length ? sheetSort(FOLDER_SORT_OPTIONS, sort) : undefined,
  };

  // Without them there is no root path, and a page would load forever.
  const librariesError =
    librariesQ.error && !librariesQ.data
      ? { error: librariesQ.error, retry: () => void librariesQ.refetch() }
      : null;

  return {
    foldersQ,
    folders,
    cards,
    current,
    browse,
    view,
    libraryId,
    root,
    folderSort,
    librariesError,
  };
}

const NO_HEAVY: HeavyField[] = [];

function useShellKindFiles<T>(
  pageKey: string,
  kind: CatalogueKind,
  heavy: HeavyField[],
  toFile: (row: CatalogueRow, root: string, heavy?: CatalogueHeavy, favorite?: boolean) => T,
) {
  const shell = useShellFiles(pageKey, kind);
  const folderId = shell.browse.library;
  const heavyQ = useQuery({
    queryKey: qk.catalogueHeavy(folderId ?? 0, kind, heavy),
    queryFn: () => api.getCatalogueHeavy(folderId ?? 0, kind, heavy),
    enabled: folderId !== null && heavy.length > 0,
  });

  const favoritesQ = useQuery({
    queryKey: qk.observatory.data(folderId),
    queryFn: folderId === null ? skipToken : () => observatoryApi.data(folderId),
    // Without both, an answer still fresh in the cache is never read again for a new key.
    staleTime: 0,
    refetchOnMount: "always",
  });
  // Unknown is not "none": a filter on favorites followed by a delete would take keepers.
  const known = favoritesQ.isFetchedAfterMount && !favoritesQ.error;
  const starred = useMemo(
    () =>
      known && favoritesQ.data ? new Set(favoritesQ.data.favorites.map((f) => f.path)) : undefined,
    [known, favoritesQ.data],
  );

  const { view, root } = shell;
  const files = useMemo(() => {
    if (!view || root === undefined || !starred) return undefined;
    const joined = heavyById(heavyQ.data);
    return view.files.map((r) => toFile(r, root, joined.get(r.id), starred.has(r.rel_path)));
  }, [view, root, starred, heavyQ.data, toFile]);

  const favoritesError = favoritesQ.error
    ? { error: favoritesQ.error, retry: () => void favoritesQ.refetch() }
    : null;

  return { ...shell, shell: { ...shell, favoritesError }, files, heavyQ };
}

/**
 * The shell's video files in the shape the video pages read.
 * `heavy` names the page-specific values to fetch for the whole library and join in by id.
 */
export function useShellVideoFiles(pageKey: string, heavy: HeavyField[] = NO_HEAVY) {
  return useShellKindFiles(pageKey, "video", heavy, catalogueToVideoFile);
}

/** The audio twin of `useShellVideoFiles`. */
export function useShellAudioFiles(pageKey: string, heavy: HeavyField[] = NO_HEAVY) {
  return useShellKindFiles(pageKey, "audio", heavy, catalogueToAudioFile);
}

/** The image twin of `useShellVideoFiles`. */
export function useShellImageFiles(pageKey: string, heavy: HeavyField[] = NO_HEAVY) {
  return useShellKindFiles(pageKey, "image", heavy, catalogueToImageFile);
}
