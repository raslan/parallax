import { useState } from "react";
import { useWatch, type UseFormReturn } from "react-hook-form";
import { Folder, Trash2 } from "lucide-react";
import { ChoiceGroup } from "@/components/ChoiceGroup";
import { DiskFolderPicker } from "@/components/folder-picker/DiskFolderPicker";
import {
  DownloadQualityFields,
  type QualityFieldValues,
} from "@/components/downloads-common/DownloadQualityFields";
import { PanelSheetContent } from "@/components/PanelSheetContent";
import { StickySheetFooter } from "@/components/StickySheetFooter";
import { TapHint } from "@/components/TapHint";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Sheet, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useIsDesktop } from "@/hooks/useIsDesktop";
import type { ShowSettingsValues } from "@/lib/schemas/shows";
import type { EpisodeOrder } from "@/types/shows";

const LABEL = "text-3xs font-medium uppercase tracking-wider text-muted-foreground";

const ORDERS: { value: EpisodeOrder; label: string }[] = [
  { value: "playlist", label: "Playlist" },
  { value: "upload_date", label: "Upload date" },
  { value: "manual", label: "Manual" },
];

/** A show's settings, saved by the form's owner as they change. */
export function ShowSettingsSheet({
  open,
  onOpenChange,
  showName,
  form,
  impersonateTargets,
  onDelete,
}: {
  onDelete: () => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  showName: string;
  form: UseFormReturn<ShowSettingsValues>;
  impersonateTargets: string[];
}) {
  const mobile = !useIsDesktop();
  const [picking, setPicking] = useState(false);
  const { setValue, control } = form;
  const folder = useWatch({ control, name: "folder" });
  const order = useWatch({ control, name: "episodeOrder" });
  const writeMetadata = useWatch({ control, name: "writeMetadata" });

  return (
    <Sheet open={open} onOpenChange={onOpenChange} modal={false}>
      <PanelSheetContent
        overlay={false}
        onInteractOutside={() => onOpenChange(false)}
        className="w-md max-w-[92vw] gap-4 bg-card"
      >
        <SheetHeader>
          <SheetTitle className="min-w-0 break-words">Settings · {showName}</SheetTitle>
          <SheetDescription>Saved as you change them.</SheetDescription>
        </SheetHeader>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto">
          <div className="space-y-1.5">
            <p className={LABEL}>Folder</p>
            <div className="flex items-center gap-2 rounded border border-border/50 bg-muted/20 px-3 py-2">
              <Folder className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              <TapHint content={folder}>
                <span className="flex-1 truncate font-mono text-xs text-muted-foreground">
                  {folder}
                </span>
              </TapHint>
              <button
                type="button"
                onClick={() => setPicking(!picking)}
                className="touch-target shrink-0 text-3xs text-primary underline underline-offset-2 transition-colors hover:text-primary/80"
              >
                Change
              </button>
            </div>
            {picking && (
              <div className="rounded border border-border/50 bg-background p-3">
                <DiskFolderPicker
                  initialPath={folder}
                  onSelect={(p) => {
                    setValue("folder", p, { shouldDirty: true });
                    setPicking(false);
                  }}
                  onClose={() => setPicking(false)}
                />
              </div>
            )}
            <p className="text-3xs text-muted-foreground">Changing this does not move any files.</p>
          </div>

          <div className="space-y-1.5">
            <p className={LABEL}>Episode order</p>
            <ChoiceGroup
              label="Episode order"
              value={order}
              onChange={(v) => setValue("episodeOrder", v, { shouldDirty: true })}
              options={ORDERS}
            />
          </div>

          <label className="flex cursor-pointer items-center gap-2">
            <Checkbox
              checked={writeMetadata}
              onCheckedChange={(c) => setValue("writeMetadata", c === true, { shouldDirty: true })}
            />
            <span className="text-xs text-foreground">Write info and artwork for each episode</span>
          </label>

          <div className="border-t border-border/30 pt-4">
            <DownloadQualityFields
              form={form as unknown as UseFormReturn<QualityFieldValues>}
              impersonateTargets={impersonateTargets}
            />
          </div>

          <div className="space-y-1.5 border-t border-border/30 pt-4">
            <p className={LABEL}>Delete show</p>
            <p className="text-3xs text-muted-foreground">
              You choose next whether its files stay on disk.
            </p>
            <Button
              variant="outline"
              onClick={onDelete}
              className="text-destructive hover:text-destructive pointer-coarse:h-11"
            >
              <Trash2 className="mr-2 h-4 w-4" />
              Delete show…
            </Button>
          </div>
        </div>

        {mobile && (
          <StickySheetFooter>
            <Button className="w-full pointer-coarse:h-11" onClick={() => onOpenChange(false)}>
              Done
            </Button>
          </StickySheetFooter>
        )}
      </PanelSheetContent>
    </Sheet>
  );
}
