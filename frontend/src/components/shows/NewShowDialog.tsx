import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { FolderOpen, Loader2 } from "lucide-react";
import { DiskFolderPicker } from "@/components/folder-picker/DiskFolderPicker";
import { FitDialogContent } from "@/components/FitDialogContent";
import { Button } from "@/components/ui/button";
import { Dialog, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { zodResolver } from "@/lib/zodResolver";
import { newShowSchema, type NewShowValues } from "@/lib/schemas/shows";

/**
 * Name a show and, if it should not live under the base folder, give it a folder of its own.
 * The page owns the request: `onSubmit` is called with the checked values.
 */
export function NewShowDialog({
  open,
  onOpenChange,
  baseDir,
  busy,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  baseDir: string;
  busy: boolean;
  onSubmit: (values: NewShowValues) => void;
}) {
  const form = useForm<NewShowValues>({
    resolver: zodResolver(newShowSchema),
    defaultValues: { name: "", folder: "" },
  });
  const [ownFolder, setOwnFolder] = useState(false);
  const [picking, setPicking] = useState(false);
  const folder = useWatch({ control: form.control, name: "folder" });
  const errors = form.formState.errors;

  const close = (next: boolean) => {
    if (!next) {
      form.reset();
      setOwnFolder(false);
      setPicking(false);
    }
    onOpenChange(next);
  };

  const useGlobal = () => {
    form.setValue("folder", "");
    setOwnFolder(false);
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <FitDialogContent onClose={() => close(false)}>
        <DialogHeader>
          <DialogTitle>New show</DialogTitle>
        </DialogHeader>
        {picking ? (
          <DiskFolderPicker
            initialPath={folder || baseDir}
            onSelect={(p) => {
              form.setValue("folder", p, { shouldValidate: true });
              setPicking(false);
            }}
            onClose={() => setPicking(false)}
          />
        ) : (
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="new-show-name">Name</Label>
              <Input id="new-show-name" autoComplete="off" autoFocus {...form.register("name")} />
              {errors.name && <p className="text-xs text-destructive">{errors.name.message}</p>}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="new-show-folder">Folder</Label>
              {ownFolder ? (
                <>
                  <div className="flex gap-2">
                    <Input
                      id="new-show-folder"
                      placeholder="/media/shows/My show"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      className="font-mono text-sm"
                      {...form.register("folder")}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      className="shrink-0 pointer-coarse:size-11"
                      aria-label="Browse"
                      onClick={() => setPicking(true)}
                    >
                      <FolderOpen className="h-4 w-4" />
                    </Button>
                  </div>
                  {errors.folder && (
                    <p className="text-xs text-destructive">{errors.folder.message}</p>
                  )}
                  <Button
                    type="button"
                    variant="link"
                    className="h-auto p-0 text-xs pointer-coarse:min-h-11"
                    onClick={useGlobal}
                  >
                    Use global
                  </Button>
                </>
              ) : (
                <div className="flex items-center justify-between gap-3">
                  <p className="min-w-0 break-all text-sm text-muted-foreground">
                    In the base folder, <span className="font-mono">{baseDir}</span>
                  </p>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="shrink-0 pointer-coarse:h-11"
                    onClick={() => setOwnFolder(true)}
                  >
                    Choose a folder
                  </Button>
                </div>
              )}
              <p className="text-xs text-muted-foreground">
                The folder is fixed when the show is made. Changing the base folder later does not
                move it.
              </p>
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                className="pointer-coarse:h-11"
                onClick={() => close(false)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={busy} className="pointer-coarse:h-11">
                {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Create show
              </Button>
            </DialogFooter>
          </form>
        )}
      </FitDialogContent>
    </Dialog>
  );
}
