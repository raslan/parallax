import { useId, type ComponentProps } from "react";
import { FitSheetContent } from "@/components/FitSheetContent";
import { RadioToggle } from "@/components/RadioToggle";
import { SettingsSheetTrigger } from "@/components/SettingsSheetTrigger";
import {
  Sheet,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import type { ImageCompressLivePhotos } from "@/types/imageCompress";

const KEEP_CLIP_HINT = "The photo is compressed and the clip stays beside it, still a Live Photo";
const SKIP_HINT = "Live Photos are left exactly as they are and are not compressed";
const REMOVE_MOTION_HINT =
  "The photo is compressed and its clip is moved with the original (or deleted when originals are not kept)";
const ACTIVE_HINT: Record<ImageCompressLivePhotos, string> = {
  keep_clip: KEEP_CLIP_HINT,
  skip: SKIP_HINT,
  remove_motion: REMOVE_MOTION_HINT,
};
const LABEL: Record<ImageCompressLivePhotos, string> = {
  keep_clip: "Keep the clip",
  skip: "Skip Live Photos",
  remove_motion: "Remove the motion",
};

const livePhotoCount = (count: number) => `${count} Live Photo${count !== 1 ? "s" : ""}`;

/**
 * What to do with the motion clip of each selected Live Photo. Props-in / callbacks-out: the page
 * decides whether "keep clip" is allowed (`liveKeepClipAllowed` for every selected Live Photo) and
 * falls back to "skip" itself, passing `fellBack` so the prompt can say so. Must sit inside a
 * `TooltipProvider` (the app shell has one).
 */
export function LivePhotoPrompt({
  count,
  value,
  onChange,
  keepClipDisabledReason,
  fellBack,
}: {
  /** How many selected images are Live Photos. */
  count: number;
  value: ImageCompressLivePhotos;
  onChange: (v: ImageCompressLivePhotos) => void;
  /** Why "keep clip" cannot be used right now; null when it can. */
  keepClipDisabledReason: string | null;
  /** The saved choice was "keep clip" but it became unavailable, so "skip" was saved instead. */
  fellBack: boolean;
}) {
  const noteId = useId();
  const disabled = keepClipDisabledReason !== null;
  return (
    <div className="flex flex-col gap-1.5 text-left" role="group" aria-label="Live Photos">
      <span className="text-xs text-muted-foreground">
        {livePhotoCount(count)} selected. What happens to their motion clips?
      </span>
      <RadioToggle
        value={value}
        onChange={onChange}
        options={[
          {
            id: "keep_clip",
            label: LABEL.keep_clip,
            disabled,
            describedBy: disabled ? noteId : undefined,
            // A disabled button takes no pointer or focus, so its hint moves into the note below.
            hint: disabled ? undefined : KEEP_CLIP_HINT,
          },
          { id: "skip", label: LABEL.skip, hint: SKIP_HINT },
          {
            id: "remove_motion",
            label: LABEL.remove_motion,
            hint: REMOVE_MOTION_HINT,
          },
        ]}
      />
      {(disabled || fellBack) && (
        <span id={noteId} className="text-2xs text-muted-foreground/70">
          {fellBack ? "Switched to Skip Live Photos. " : ""}
          {disabled ? keepClipDisabledReason : ""}
        </span>
      )}
      <span className="text-2xs text-muted-foreground/70">{ACTIVE_HINT[value]}.</span>
    </div>
  );
}

/**
 * The prompt on a phone, where it would take half the screen out of the selection bar: the bar
 * holds the current answer (and says when it was switched for the user) and opens the prompt.
 */
export function LivePhotoSheet(props: ComponentProps<typeof LivePhotoPrompt>) {
  const { count, value, fellBack } = props;
  return (
    // Fills its line, so the trigger ends where the bar's other rows do.
    <div className="grow">
      <Sheet>
        <SheetTrigger asChild>
          <SettingsSheetTrigger
            value={livePhotoCount(count)}
            detail={` · ${fellBack ? "Switched to " : ""}${LABEL[value]}`}
            action="Choose"
          />
        </SheetTrigger>
        <FitSheetContent side="bottom" className="gap-3 rounded-t-xl">
          <SheetHeader>
            <SheetTitle>Live Photos</SheetTitle>
            <SheetDescription className="sr-only">
              Choose what happens to the motion clips of the selected Live Photos.
            </SheetDescription>
          </SheetHeader>
          <LivePhotoPrompt {...props} />
        </FitSheetContent>
      </Sheet>
    </div>
  );
}
