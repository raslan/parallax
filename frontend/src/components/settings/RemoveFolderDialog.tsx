import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { FitDialogContent } from "@/components/FitDialogContent";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api, qk } from "@/lib/api";
import { getErrorMessage } from "@/lib/api/client";
import { MEDIA_KINDS } from "@/lib/libraryKinds";
import type { LibraryFolder } from "@/types/libraryFolder";

function sizeLabel(bytes: number) {
  return bytes >= 1024 ** 3
    ? `${(bytes / 1024 ** 3).toFixed(2)} GB`
    : `${Math.max(1, Math.round(bytes / 1024 ** 2))} MB`;
}

/**
 * Removing a folder takes its libraries, records, thumbnails and caches out of Parallax; the media
 * stays on disk. Kept, the folder waits in the Removed list so adding it again brings it back.
 */
export function RemoveFolderDialog({
  folder,
  onClose,
  onRemoved,
}: {
  folder: LibraryFolder | null;
  onClose: () => void;
  onRemoved: (kept: boolean) => void;
}) {
  const [deleteLeftovers, setDeleteLeftovers] = useState(false);
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const leftovers = useQuery({
    queryKey: qk.libraryFolderLeftovers(folder?.id ?? 0),
    queryFn: () => api.getLibraryFolderLeftovers(folder!.id),
    enabled: !!folder && !busy,
  });
  const found = leftovers.data ?? [];

  const close = () => {
    setDeleteLeftovers(false);
    setError("");
    onClose();
  };

  const remove = async (keep: boolean) => {
    if (!folder) return;
    setBusy(true);
    setError("");
    try {
      await api.removeLibraryFolder(folder.id, { keep, deleteLeftovers });
      queryClient.removeQueries({ queryKey: qk.libraryFolderLeftovers(folder.id) });
      onRemoved(keep);
      close();
    } catch (e) {
      setError(getErrorMessage(e, "Could not remove the folder"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={!!folder} onOpenChange={(open) => !open && close()}>
      <FitDialogContent onClose={close}>
        <DialogHeader>
          <DialogTitle>Remove {folder?.name}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3 py-1 text-sm text-muted-foreground">
          <p>
            Takes this folder and everything Parallax keeps about its files out of Parallax. The
            files on disk are never touched.
          </p>
          {found.length > 0 && (
            <div className="space-y-2 rounded-md border border-amber-500/30 bg-amber-500/5 px-4 py-3">
              {found.map((f) => (
                <p key={f.kind} className="text-xs">
                  <span className="font-medium text-foreground">
                    {MEDIA_KINDS.find((k) => k.kind === f.kind)?.label}:
                  </span>{" "}
                  {f.count} original{f.count === 1 ? "" : "s"} in{" "}
                  <code className="font-mono">{f.dir_name}</code> ({sizeLabel(f.total_bytes)})
                </p>
              ))}
              <label className="flex cursor-pointer select-none items-center gap-2 text-foreground">
                <Checkbox
                  checked={deleteLeftovers}
                  onCheckedChange={(c) => setDeleteLeftovers(c === true)}
                />
                Delete these originals from disk too
              </label>
            </div>
          )}
          {error && <p className="text-destructive">{error}</p>}
        </div>
        <DialogFooter className="flex-col gap-2 sm:flex-col pointer-coarse:*:h-11">
          <Button disabled={busy} onClick={() => void remove(true)} className="w-full">
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Remove, keep favorites and names
          </Button>
          <Button
            variant="destructive"
            disabled={busy}
            onClick={() => void remove(false)}
            className="w-full"
          >
            Remove everything
          </Button>
          <Button variant="outline" onClick={close} className="w-full">
            Cancel
          </Button>
        </DialogFooter>
      </FitDialogContent>
    </Dialog>
  );
}
