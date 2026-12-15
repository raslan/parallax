import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { FolderPlus } from "lucide-react";
import { toast } from "sonner";
import { AddFolderDialog } from "@/components/settings/AddFolderDialog";
import { EmptyState } from "@/components/EmptyState";
import { QueryError } from "@/components/QueryError";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { api, audioLibrariesApi, imageApi, qk } from "@/lib/api";
import { getErrorMessage } from "@/lib/api/client";
import { MEDIA_KINDS } from "@/lib/libraryKinds";
import type { LibraryFolder } from "@/types/libraryFolder";

/** A listing scan only: it makes the files appear. Hashes and detections wait until they are asked for. */
function startScan({ kind, id }: LibraryFolder["libraries"][number]) {
  if (kind === "video") return api.scanLibrary(id);
  if (kind === "audio") return audioLibrariesApi.scanLibrary(id);
  return imageApi.scanLibrary(id, { run_phash: false, run_nudenet: false, reset: false });
}

/** Settings → Libraries: every added folder and the types it is a library of, and the add flow. */
export function LibrariesTab() {
  const queryClient = useQueryClient();
  const [adding, setAdding] = useState(false);
  const folders = useQuery({
    queryKey: qk.libraryFolders(),
    queryFn: () => api.getLibraryFolders(),
  });

  const added = async (folder: LibraryFolder) => {
    const results = await Promise.allSettled(folder.libraries.map(startScan));
    const failed = results.find((r) => r.status === "rejected");
    if (failed) {
      toast.error(`Added ${folder.name}, but the scan did not start`, {
        description: getErrorMessage(failed.reason, "Could not start the scan"),
      });
    } else {
      toast.success(`Added ${folder.name}`);
    }
    await Promise.all(
      [qk.libraryFolders(), qk.libraries(), qk.imageLibraries(), qk.audioLibraries()].map((key) =>
        queryClient.invalidateQueries({ queryKey: key }),
      ),
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          A folder can be a library of videos, images and audio at once. Add it here, once.
        </p>
        <Button type="button" size="sm" className="shrink-0" onClick={() => setAdding(true)}>
          <FolderPlus className="h-4 w-4 mr-2" />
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
              <Card>
                <CardContent className="flex flex-wrap items-center justify-between gap-2 py-3">
                  <div className="min-w-0">
                    <p className="font-medium truncate">{f.name}</p>
                    <p className="text-xs font-mono text-muted-foreground truncate" title={f.path}>
                      {f.path}
                    </p>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {MEDIA_KINDS.filter((k) => f.libraries.some((l) => l.kind === k.kind))
                      .map((k) => k.label)
                      .join(" · ")}
                  </p>
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      )}

      <AddFolderDialog
        open={adding}
        onOpenChange={setAdding}
        onAdded={(folder) => void added(folder)}
      />
    </div>
  );
}
