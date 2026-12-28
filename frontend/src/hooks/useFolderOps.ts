import { useState, type ComponentProps } from "react";
import { useNavigate } from "react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { invalidateObservatory } from "@/hooks/observatory/invalidateObservatory";
import { folderOpsApi, qk } from "@/lib/api";
import { getErrorMessage } from "@/lib/api/client";
import type { RenameItem } from "@/lib/organizeRename";
import type { MergeFolderDialog } from "@/components/browse/MergeFolderDialog";
import type { RenameDialog } from "@/components/organize/RenameDialog";
import type { FolderNodeInfo } from "@/types/organize";

interface Target {
  /** The library folder that was open when the dialog was. */
  folderId: number;
  libraryName: string;
  folder: FolderNodeInfo;
}

const NONE_TAKEN: ReadonlySet<string> = new Set();

/** Card paths are NFC, the folder list is spelled as on disk. */
const nfc = (path: string) => path.normalize("NFC");

/** "Merge instead" sends what was typed, which can differ from the folder in letter case. */
function findFolder(folders: string[] | undefined, path: string | null): string | null {
  if (path === null) return null;
  const match = (same: (p: string) => string) => folders?.find((p) => same(p) === same(path));
  return match(nfc) ?? match((p) => nfc(p).toLowerCase()) ?? null;
}

/** Why `source` cannot be merged into `path`. */
function mergeBlocked(source: string, path: string): string | undefined {
  if (nfc(path) === nfc(source)) return "This is the folder being merged";
  return nfc(path).startsWith(`${nfc(source)}/`) ? "Inside the folder being merged" : undefined;
}

/**
 * Rename and merge for the folder cards of the open library folder, with their dialogs' props.
 * A destination of "" is the library's top folder; null is nothing chosen.
 */
export function useFolderOps(library: { id: number; name: string } | null) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [renaming, setRenaming] = useState<Target | null>(null);
  const [merging, setMerging] = useState<Target | null>(null);
  const [dest, setDest] = useState<string | null>(null);

  const listQ = useQuery({
    queryKey: qk.libraryFolderDirs(merging?.folderId ?? 0),
    queryFn: () => folderOpsApi.listFolders(merging?.folderId ?? 0),
    enabled: merging !== null,
    staleTime: 0,
  });
  const source = merging?.folder.path ?? "";
  const folders = listQ.data?.folders;
  const blocked = (path: string) => mergeBlocked(source, path);
  const destinations = folders && ["", ...folders.filter((p) => !blocked(p))];
  const chosen = findFolder(destinations, dest);
  const previewQ = useQuery({
    queryKey: qk.libraryFolderMergePreview(merging?.folderId ?? 0, source, chosen),
    queryFn: () => folderOpsApi.mergePreview(merging?.folderId ?? 0, source, chosen ?? ""),
    enabled: merging !== null && chosen !== null,
    // Merge is offered on a preview, so never on one from before.
    gcTime: 0,
    retry: false,
  });

  // A failed merge can have moved some files, so this runs either way.
  const refresh = () =>
    Promise.all([
      invalidateObservatory(qc),
      qc.invalidateQueries({ queryKey: qk.libraryFolders() }),
      qc.invalidateQueries({ queryKey: qk.libraries() }),
      qc.invalidateQueries({ queryKey: qk.imageLibraries() }),
      qc.invalidateQueries({ queryKey: qk.audioLibraries() }),
    ]);

  const target = (folder: FolderNodeInfo): Target | null =>
    library && { folderId: library.id, libraryName: library.name, folder };

  const openMerge = (next: Target | null, into: string | null = null) => {
    setDest(into);
    setMerging(next);
  };

  const rename = async ([item]: RenameItem[]) => {
    if (!renaming || !item) return;
    try {
      await folderOpsApi.rename(renaming.folderId, item.path, item.name);
      toast.success(`Renamed folder to ${item.name}`);
    } finally {
      void refresh();
    }
  };

  const mergeInstead = (name: string) => {
    if (!renaming) return;
    const { path } = renaming.folder;
    setRenaming(null);
    openMerge(renaming, `${path.slice(0, path.lastIndexOf("/") + 1)}${name}`);
  };

  const merge = async () => {
    if (!merging || chosen === null) return;
    try {
      const { job_id: jobId } = await folderOpsApi.merge(merging.folderId, source, chosen);
      if (jobId === null) {
        toast.success(`Merged ${merging.folder.name}`);
      } else {
        toast.success("Merging as a job", {
          action: { label: "View job", onClick: () => void navigate(`/jobs?focus=${jobId}`) },
        });
        void qc.invalidateQueries({ queryKey: qk.jobs() });
      }
    } finally {
      void refresh();
    }
  };

  const renameProps: ComponentProps<typeof RenameDialog> = {
    open: renaming !== null,
    onOpenChange: (open) => {
      if (!open) setRenaming(null);
    },
    noun: "folder",
    items: renaming ? [{ path: renaming.folder.path, name: renaming.folder.name }] : [],
    // The server decides what is taken, so its answer can offer a merge.
    taken: NONE_TAKEN,
    onSubmit: rename,
    onConflict: mergeInstead,
  };

  const failed = listQ.error ?? previewQ.error;
  const mergeProps: ComponentProps<typeof MergeFolderDialog> = {
    name: merging?.folder.name ?? null,
    topName: merging?.libraryName ?? "",
    folders,
    source: findFolder(folders, source) ?? source,
    blocked,
    dest: chosen,
    onDest: setDest,
    preview: previewQ.isFetching || previewQ.isError ? undefined : previewQ.data,
    loading: previewQ.isFetching,
    loadError: failed ? getErrorMessage(failed, "Could not read the folders") : undefined,
    onSubmit: merge,
    onClose: () => setMerging(null),
  };

  return {
    onRename: (folder: FolderNodeInfo) => setRenaming(target(folder)),
    onMerge: (folder: FolderNodeInfo) => openMerge(target(folder)),
    renameProps,
    mergeProps,
  };
}
