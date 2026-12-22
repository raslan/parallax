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
  folder: FolderNodeInfo;
}

const NONE_TAKEN: ReadonlySet<string> = new Set();

/** Card paths are NFC, the folder list is spelled as on disk. */
const nfc = (path: string) => path.normalize("NFC");

/** Rename and merge for the folder cards of one library folder, with their dialogs' props. */
export function useFolderOps(folderId: number | null) {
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
  const destinations = (listQ.data?.folders ?? []).filter(
    (p) => nfc(p) !== nfc(source) && !nfc(p).startsWith(`${nfc(source)}/`),
  );
  const chosen = destinations.find((p) => dest !== null && nfc(p) === nfc(dest));
  const previewQ = useQuery({
    queryKey: qk.libraryFolderMergePreview(merging?.folderId ?? 0, source, chosen ?? ""),
    queryFn: () => folderOpsApi.mergePreview(merging?.folderId ?? 0, source, chosen ?? ""),
    enabled: merging !== null && chosen !== undefined,
    staleTime: 0,
    retry: false,
  });

  // A failed merge can have moved some files, so this runs either way.
  const refresh = () =>
    Promise.all([
      invalidateObservatory(qc),
      qc.invalidateQueries({ queryKey: qk.libraryFolders() }),
    ]);

  const openMerge = (folder: FolderNodeInfo, into: string | null = null) => {
    if (folderId === null) return;
    setDest(into);
    setMerging({ folderId, folder });
  };

  const rename = async ([item]: RenameItem[]) => {
    if (!renaming || !item) return;
    await folderOpsApi.rename(renaming.folderId, item.path, item.name);
    toast.success(`Renamed folder to ${item.name}`);
    void refresh();
  };

  const mergeInstead = (name: string) => {
    if (!renaming) return;
    const { folder } = renaming;
    const parent = folder.path.slice(0, folder.path.lastIndexOf("/") + 1);
    setRenaming(null);
    openMerge(folder, `${parent}${name}`);
  };

  const merge = async () => {
    if (!merging || chosen === undefined) return;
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
    destinations: listQ.data ? destinations : undefined,
    dest: chosen ?? null,
    onDest: setDest,
    preview: previewQ.data,
    loading: previewQ.isFetching,
    loadError: failed ? getErrorMessage(failed, "Could not read the folders") : undefined,
    onSubmit: merge,
    onClose: () => setMerging(null),
  };

  return {
    onRename: (folder: FolderNodeInfo) => {
      if (folderId !== null) setRenaming({ folderId, folder });
    },
    onMerge: (folder: FolderNodeInfo) => openMerge(folder),
    renameProps,
    mergeProps,
  };
}
