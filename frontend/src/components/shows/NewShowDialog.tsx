import { useEffect, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { Loader2 } from "lucide-react";
import { DiskFolderPicker } from "@/components/folder-picker/DiskFolderPicker";
import { FitDialogContent } from "@/components/FitDialogContent";
import { Button } from "@/components/ui/button";
import { Dialog, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useNewShowFolder } from "@/hooks/useNewShowFolder";
import { zodResolver } from "@/lib/zodResolver";
import { newShowSchema, type NewShowValues } from "@/lib/schemas/shows";

/**
 * Names a show and picks the base folder its own folder is made in. The page owns the request:
 * `onSubmit` is called with the checked values.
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
  /** The base folder from the settings. */
  baseDir: string;
  busy: boolean;
  onSubmit: (values: NewShowValues) => void;
}) {
  const form = useForm<NewShowValues>({
    resolver: zodResolver(newShowSchema),
    defaultValues: { name: "", baseDir: "" },
  });
  const [picking, setPicking] = useState(false);
  const name = useWatch({ control: form.control, name: "name" });
  const own = useWatch({ control: form.control, name: "baseDir" });
  const base = own || baseDir;
  const { preview, settled, failed } = useNewShowFolder(name, base);
  const problem = settled ? preview?.problem : null;
  const errors = form.formState.errors;

  // The page closes the dialog itself once the show is made.
  useEffect(() => {
    if (!open) form.reset();
  }, [open, form]);

  const close = (next: boolean) => {
    if (!next) setPicking(false);
    onOpenChange(next);
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <FitDialogContent onClose={() => close(false)}>
        <DialogHeader>
          <DialogTitle>{picking ? "Base folder for this show" : "New show"}</DialogTitle>
        </DialogHeader>
        {picking ? (
          <DiskFolderPicker
            initialPath={base}
            onSelect={(p) => {
              form.setValue("baseDir", p === baseDir ? "" : p);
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
              <p className="text-sm font-medium">Base folder</p>
              <div className="flex items-center justify-between gap-3">
                <p className="min-w-0 break-all font-mono text-sm">{base}</p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="shrink-0 pointer-coarse:h-11"
                  onClick={() => setPicking(true)}
                >
                  Choose a base folder
                </Button>
              </div>
              {own && (
                <Button
                  type="button"
                  variant="link"
                  className="h-auto p-0 text-xs pointer-coarse:min-h-11"
                  onClick={() => form.setValue("baseDir", "")}
                >
                  Use the one from the Custom Shows page
                </Button>
              )}
            </div>

            <div className="space-y-1.5" aria-live="polite">
              <p className="text-sm font-medium">The show&apos;s folder</p>
              {preview?.folder ? (
                <p className="break-all font-mono text-sm">{preview.folder}</p>
              ) : (
                !problem && (
                  <p className="text-sm text-muted-foreground">
                    {failed
                      ? "The folder could not be worked out. You can still create the show."
                      : "A folder with the show's name, made inside the base folder."}
                  </p>
                )
              )}
              {problem && <p className="text-xs text-destructive">{problem}</p>}
              {preview?.exists && !problem && (
                <p className="text-xs text-muted-foreground">
                  This folder already exists and is not empty. Its files stay as they are.
                </p>
              )}
              <p className="text-xs text-muted-foreground">
                You can move the show later in its settings.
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
              <Button type="submit" disabled={busy || !!problem} className="pointer-coarse:h-11">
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
