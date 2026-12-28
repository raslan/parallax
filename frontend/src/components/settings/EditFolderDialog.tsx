import { useState } from "react";
import { FolderOpen, Loader2, X } from "lucide-react";
import { DiskFolderPicker } from "@/components/folder-picker/DiskFolderPicker";
import { FitDialogContent } from "@/components/FitDialogContent";
import { Button } from "@/components/ui/button";
import { Tip } from "@/components/Tip";
import { Dialog, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api";
import { getErrorMessage } from "@/lib/api/client";
import type { LibraryFolder } from "@/types/libraryFolder";

type StartField = "obs_media_start" | "obs_audio_start";

const STARTS: { field: StartField; label: string; hint: string }[] = [
  {
    field: "obs_media_start",
    label: "Observatory starts at (photos and videos)",
    hint: "A folder inside this one. Empty means the folder itself.",
  },
  {
    field: "obs_audio_start",
    label: "Observatory Audio starts at",
    hint: "Separate from the one above. Empty means the folder itself.",
  },
];

/** Rename a folder and say where Observatory opens inside it, for photos and videos and for audio. */
export function EditFolderDialog({
  folder,
  onClose,
  onSaved,
}: {
  folder: LibraryFolder | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [draft, setDraft] = useState<{
    name: string;
    obs_media_start: string;
    obs_audio_start: string;
  } | null>(null);
  const [picking, setPicking] = useState<StartField | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const values = draft ?? {
    name: folder?.name ?? "",
    obs_media_start: folder?.obs_media_start ?? "",
    obs_audio_start: folder?.obs_audio_start ?? "",
  };
  const set = (field: keyof typeof values, value: string) =>
    setDraft({ ...values, [field]: value });

  const close = () => {
    setDraft(null);
    setPicking(null);
    setError("");
    onClose();
  };

  const save = async () => {
    if (!folder) return;
    setBusy(true);
    setError("");
    try {
      await api.updateLibraryFolder(folder.id, {
        name: values.name.trim(),
        obs_media_start: values.obs_media_start.trim(),
        obs_audio_start: values.obs_audio_start.trim(),
      });
      onSaved();
      close();
    } catch (e) {
      setError(getErrorMessage(e, "Could not save"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={!!folder} onOpenChange={(open) => !open && close()}>
      <FitDialogContent onClose={close}>
        <DialogHeader>
          <DialogTitle>Edit {folder?.name}</DialogTitle>
        </DialogHeader>
        {picking && folder ? (
          <DiskFolderPicker
            initialPath={values[picking] || folder.path}
            onSelect={(p) => {
              set(picking, p);
              setPicking(null);
            }}
            onClose={() => setPicking(null)}
          />
        ) : (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <div className="space-y-1.5">
              <Label htmlFor="edit-folder-name">Name</Label>
              <Input
                id="edit-folder-name"
                name="name"
                value={values.name}
                onChange={(e) => set("name", e.target.value)}
                className="pointer-coarse:h-11"
              />
            </div>
            {STARTS.map(({ field, label, hint }) => (
              <div key={field} className="space-y-1.5">
                <Label htmlFor={`edit-${field}`}>{label}</Label>
                <div className="flex gap-2">
                  <Input
                    id={`edit-${field}`}
                    name={field}
                    value={values[field]}
                    placeholder={folder?.path}
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    onChange={(e) => set(field, e.target.value)}
                    className="font-mono text-sm pointer-coarse:h-11"
                  />
                  {values[field] && (
                    <Tip label="Clear">
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="shrink-0 pointer-coarse:size-11"
                        aria-label={`Clear ${label}`}
                        onClick={() => set(field, "")}
                      >
                        <X className="h-4 w-4" />
                      </Button>
                    </Tip>
                  )}
                  <Tip label="Browse">
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      className="shrink-0 pointer-coarse:size-11"
                      aria-label="Browse"
                      onClick={() => setPicking(field)}
                    >
                      <FolderOpen className="h-4 w-4" />
                    </Button>
                  </Tip>
                </div>
                <p className="text-xs text-muted-foreground">{hint}</p>
              </div>
            ))}
            {error && <p className="text-sm text-destructive">{error}</p>}
            <DialogFooter className="pointer-coarse:*:h-11">
              <Button type="button" variant="outline" onClick={close}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy || !values.name.trim()}>
                {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Save
              </Button>
            </DialogFooter>
          </form>
        )}
      </FitDialogContent>
    </Dialog>
  );
}
