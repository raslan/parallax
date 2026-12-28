import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { FolderOpen, Loader2 } from "lucide-react";
import { DiskFolderPicker } from "@/components/folder-picker/DiskFolderPicker";
import { FitDialogContent } from "@/components/FitDialogContent";
import { Button } from "@/components/ui/button";
import { Tip } from "@/components/Tip";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, qk } from "@/lib/api";
import { getErrorMessage } from "@/lib/api/client";
import { MEDIA_KINDS, kindsToAdd } from "@/lib/libraryKinds";
import type { CatalogueKind } from "@/types/catalogue";
import type { LibraryFolder } from "@/types/libraryFolder";

/**
 * Add one folder as a video, image and audio library at once: pick the folder, see how many files of
 * each type it holds, tick the types. Types with no files start unticked. `onAdded` gets the new
 * folder after the server accepted it; a refusal (the folder overlaps a library of a ticked type)
 * stays in the dialog as plain text.
 */
export function AddFolderDialog({
  open,
  onOpenChange,
  onAdded,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAdded: (folder: LibraryFolder) => void;
}) {
  const [path, setPath] = useState("");
  const [counted, setCounted] = useState("");
  const [ticks, setTicks] = useState<Partial<Record<CatalogueKind, boolean>>>({});
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const preview = useQuery({
    queryKey: qk.libraryFolderPreview(counted),
    queryFn: () => api.previewLibraryFolder(counted),
    enabled: counted !== "",
    retry: false,
  });
  const kinds = kindsToAdd(preview.data, ticks);

  const close = (next: boolean) => {
    if (!next) {
      setPath("");
      setCounted("");
      setTicks({});
      setPicking(false);
      setError("");
    }
    onOpenChange(next);
  };

  // The ticks belong to the folder that was counted, so counting another one starts them over.
  const count = (next: string) => {
    if (next === counted) return;
    setCounted(next);
    setTicks({});
  };

  const choose = (next: string) => {
    setPath(next);
    count(next.trim());
    setError("");
  };

  const submit = async () => {
    if (!path.trim().startsWith("/")) return setError("Path must be absolute (start with /).");
    if (path.trim() !== counted) {
      count(path.trim());
      return setError("Check what this folder holds, then press Add folder.");
    }
    if (preview.isFetching) return;
    if (kinds.length === 0) return setError("Tick at least one type.");
    setBusy(true);
    setError("");
    try {
      const folder = await api.createLibraryFolder({ path: path.trim(), kinds });
      close(false);
      onAdded(folder);
    } catch (e: unknown) {
      setError(getErrorMessage(e, "Could not add the folder"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <FitDialogContent onClose={() => close(false)}>
        <DialogHeader>
          <DialogTitle>Add a folder</DialogTitle>
        </DialogHeader>
        {picking ? (
          <DiskFolderPicker
            onSelect={(p) => {
              choose(p);
              setPicking(false);
            }}
            onClose={() => setPicking(false)}
          />
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
            className="space-y-4"
          >
            <div className="space-y-1.5">
              <Label htmlFor="add-folder-path">Folder</Label>
              <div className="flex gap-2">
                <Input
                  id="add-folder-path"
                  name="path"
                  value={path}
                  placeholder="/media/library"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  onChange={(e) => setPath(e.target.value)}
                  onBlur={() => count(path.trim())}
                  className="font-mono text-sm pointer-coarse:h-11"
                />
                <Tip label="Browse">
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="shrink-0 pointer-coarse:size-11"
                    onClick={() => setPicking(true)}
                    aria-label="Browse"
                  >
                    <FolderOpen className="h-4 w-4" />
                  </Button>
                </Tip>
              </div>
            </div>

            <fieldset className="space-y-2" disabled={busy}>
              <legend className="text-sm font-medium">Add it as</legend>
              {counted === "" && (
                <p className="text-xs text-muted-foreground">
                  Choose a folder to see what it holds.
                </p>
              )}
              {preview.isFetching && (
                <p className="flex items-center gap-2 text-xs text-muted-foreground" role="status">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                  Counting files…
                </p>
              )}
              {preview.isError && (
                <p className="text-xs text-destructive">
                  {getErrorMessage(preview.error, "Cannot read that folder")}
                </p>
              )}
              {MEDIA_KINDS.map(({ kind, label }) => {
                const n = preview.data?.[kind];
                return (
                  <div key={kind} className="flex items-center gap-2.5">
                    <Checkbox
                      id={`add-folder-${kind}`}
                      checked={kinds.includes(kind)}
                      onCheckedChange={(c) => setTicks((t) => ({ ...t, [kind]: c === true }))}
                    />
                    <Label htmlFor={`add-folder-${kind}`} className="cursor-pointer font-normal">
                      {label}
                      {n !== undefined && (
                        <span className="ml-2 text-muted-foreground">
                          {n.toLocaleString()} {n === 1 ? "file" : "files"}
                        </span>
                      )}
                    </Label>
                  </div>
                );
              })}
            </fieldset>

            <p className="text-xs text-muted-foreground">
              The folder is scanned as soon as it is added, so its files show up.
            </p>

            <p className="min-h-5 text-sm text-destructive" role="alert">
              {error}
            </p>
            <DialogFooter className="pointer-coarse:*:h-11">
              <Button type="button" variant="ghost" onClick={() => close(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                {busy && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                Add folder
              </Button>
            </DialogFooter>
          </form>
        )}
      </FitDialogContent>
    </Dialog>
  );
}
