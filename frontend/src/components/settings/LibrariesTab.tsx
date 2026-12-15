import { useState } from "react";
import { useSearchParams } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import { FolderPlus } from "lucide-react";
import { toast } from "sonner";
import { AddFolderDialog } from "@/components/settings/AddFolderDialog";
import { EditFolderDialog } from "@/components/settings/EditFolderDialog";
import { FolderCard } from "@/components/settings/FolderCard";
import { MeasureView } from "@/components/settings/MeasureView";
import { RemoveFolderDialog } from "@/components/settings/RemoveFolderDialog";
import { RemovedFolders } from "@/components/settings/RemovedFolders";
import { EmptyState } from "@/components/EmptyState";
import { QueryError } from "@/components/QueryError";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/hooks/useConfirm";
import { useLibraryFolders } from "@/hooks/useLibraryFolders";
import { api, audioLibrariesApi, imageApi, qk } from "@/lib/api";
import { getErrorMessage } from "@/lib/api/client";
import type { LibraryFolder } from "@/types/libraryFolder";

/** A listing scan only: it makes the files appear. Hashes and detections wait until they are asked for. */
function startScan({ kind, id }: LibraryFolder["libraries"][number]) {
  if (kind === "video") return api.scanLibrary(id);
  if (kind === "audio") return audioLibrariesApi.scanLibrary(id);
  return imageApi.scanLibrary(id, { run_phash: false, run_nudenet: false, reset: false });
}

/** Settings → Libraries: every added folder and the types it is a library of; add, scan, edit, remove. */
export function LibrariesTab() {
  const queryClient = useQueryClient();
  const confirm = useConfirm();
  const { folders, removed, summaries, isScanning } = useLibraryFolders();
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<LibraryFolder | null>(null);
  const [removing, setRemoving] = useState<LibraryFolder | null>(null);
  const [params, setParams] = useSearchParams();
  const measuring = folders.data?.find((f) => String(f.id) === params.get("measure"));

  const refresh = () =>
    Promise.all(
      [
        qk.libraryFolders(),
        qk.removedLibraryFolders(),
        qk.libraries(),
        qk.imageLibraries(),
        qk.audioLibraries(),
        qk.jobs(),
      ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
    );

  /** Starts the listing scan of each type; one that is already running (409) is fine. */
  const scan = async (folder: LibraryFolder, announce: string) => {
    const results = await Promise.allSettled(folder.libraries.map(startScan));
    const failed = results.find(
      (r) => r.status === "rejected" && !String(r.reason).includes("409"),
    );
    if (failed?.status === "rejected") {
      toast.error(`${announce}, but the scan did not start`, {
        description: getErrorMessage(failed.reason, "Could not start the scan"),
      });
    } else if (announce) {
      toast.success(announce);
    }
    await refresh();
  };

  const restore = async (folder: LibraryFolder) => {
    try {
      const back = await api.restoreLibraryFolder(folder.id);
      await scan(back, `Restored ${back.name}`);
    } catch (e) {
      toast.error(getErrorMessage(e, "Could not restore the folder"));
      await refresh();
    }
  };

  const forget = async (folder: LibraryFolder) => {
    const ok = await confirm({
      title: `Delete ${folder.name} for good?`,
      description: "Its kept favorites and names are forgotten. The files on disk are not touched.",
      confirmText: "Delete for good",
      destructive: true,
    });
    if (!ok) return;
    try {
      await api.forgetLibraryFolder(folder.id);
    } catch (e) {
      toast.error(getErrorMessage(e, "Could not delete the folder"));
    }
    await refresh();
  };

  if (measuring)
    return <MeasureView folder={measuring} onBack={() => setParams({ tab: "libraries" })} />;

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          A folder can be a library of videos, images and audio at once. Add it here, once.
        </p>
        <Button type="button" size="sm" className="shrink-0" onClick={() => setAdding(true)}>
          <FolderPlus className="mr-2 h-4 w-4" />
          Add folder
        </Button>
      </div>

      {folders.error ? (
        <QueryError error={folders.error} onRetry={() => void folders.refetch()} />
      ) : folders.data?.length === 0 ? (
        <EmptyState
          icon={FolderPlus}
          title="No folders yet"
          description="Add a folder to browse, scan and manage what is in it."
          size="sm"
        />
      ) : (
        <ul className="space-y-2">
          {folders.data?.map((f) => (
            <li key={f.id}>
              <FolderCard
                name={f.name}
                path={f.path}
                summaries={summaries(f)}
                scanning={isScanning(f)}
                onScan={() => void scan(f, "")}
                onEdit={() => setEditing(f)}
                onCoverage={() => setParams({ tab: "libraries", measure: String(f.id) })}
                onRemove={() => setRemoving(f)}
              />
            </li>
          ))}
        </ul>
      )}

      <RemovedFolders
        folders={removed.data ?? []}
        onRestore={(f) => void restore(f)}
        onForget={(f) => void forget(f)}
      />

      <AddFolderDialog
        open={adding}
        onOpenChange={setAdding}
        onAdded={(folder) => void scan(folder, `Added ${folder.name}`)}
      />
      <EditFolderDialog
        folder={editing}
        onClose={() => setEditing(null)}
        onSaved={() => void refresh()}
      />
      <RemoveFolderDialog
        folder={removing}
        onClose={() => setRemoving(null)}
        onRemoved={(kept) => {
          toast.success(kept ? "Removed. It is kept in the Removed list." : "Removed");
          void refresh();
        }}
      />
    </div>
  );
}
