import { AudioLines, Loader2 } from "lucide-react";
import { AllFilesCard } from "@/components/audio-controls/AllFilesCard";
import { TrackGroupCard } from "@/components/audio-controls/TrackGroupCard";
import { PanelSheetContent } from "@/components/PanelSheetContent";
import { StickySheetFooter } from "@/components/StickySheetFooter";
import { TapHint } from "@/components/TapHint";
import { Button } from "@/components/ui/button";
import { Sheet, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import type { useEditTracks } from "@/hooks/useEditTracks";
import { editError } from "@/lib/audioTracks";

export function EditTracksSheet({
  tracks,
  files,
  running,
  starting,
  onApply,
}: {
  tracks: ReturnType<typeof useEditTracks>;
  files: number;
  /** A change job is already going. */
  running: boolean;
  starting: boolean;
  onApply: () => void;
}) {
  const { groups, edits, changes } = tracks;
  const invalid = groups.some((g) => editError(g, edits[g.id]!));
  const reason = running ? "Wait for the running change to finish" : undefined;
  const count = changes.length;

  return (
    <Sheet open={tracks.open} onOpenChange={(open) => !open && tracks.close()} modal={false}>
      <PanelSheetContent
        overlay={false}
        className="w-full sm:w-120"
        onInteractOutside={(e) => e.preventDefault()}
      >
        <SheetHeader>
          <SheetTitle>
            Edit tracks · {files === 1 ? "1 file" : `${files.toLocaleString()} files`}
          </SheetTitle>
          <SheetDescription>Set it once, then adjust any group.</SheetDescription>
        </SheetHeader>

        <AllFilesCard
          groups={groups}
          edits={edits}
          rule={tracks.rule}
          without={tracks.without}
          onChange={tracks.changeRule}
        />

        {groups.map((group) => (
          <TrackGroupCard
            key={group.id}
            group={group}
            edit={edits[group.id]!}
            defaultOpen={groups.length === 1}
            onChange={(edit) => tracks.setEdit(group, edit)}
          />
        ))}

        {tracks.error && <p className="text-xs text-red-400 wrap-anywhere">{tracks.error}</p>}

        <StickySheetFooter>
          <TapHint content={reason}>
            <Button
              className="w-full pointer-coarse:h-11"
              onClick={onApply}
              disabled={count === 0 || invalid || running || starting}
              title={reason}
            >
              {starting ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <AudioLines className="mr-2 h-4 w-4" />
              )}
              Apply to {count === 1 ? "1 file" : `${count.toLocaleString()} files`}
            </Button>
          </TapHint>
        </StickySheetFooter>
      </PanelSheetContent>
    </Sheet>
  );
}
