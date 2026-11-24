import { RadioToggle } from "@/components/RadioToggle";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { ImageCompressLivePhotos } from "@/types/imageCompress";

/**
 * What to do with the motion clip of each selected Live Photo. Props-in / callbacks-out: the page
 * decides whether "keep clip" is allowed (`liveKeepClipAllowed` for every selected Live Photo) and
 * falls back to "skip" itself, passing `fellBack` so the prompt can say so.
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
  /** The saved choice was "keep clip" but it became unavailable, so "skip" is in effect. */
  fellBack: boolean;
}) {
  return (
    <TooltipProvider delayDuration={150}>
      <div className="flex flex-col gap-1.5 text-left" role="group" aria-label="Live Photos">
        <span className="text-xs text-muted-foreground">
          {count} Live Photo{count !== 1 ? "s" : ""} selected. What happens to their motion clips?
        </span>
        <RadioToggle
          value={value}
          onChange={onChange}
          options={[
            {
              id: "keep_clip",
              label: "Keep the clip",
              disabled: keepClipDisabledReason !== null,
              hint: "The photo is compressed and the clip stays beside it, still a Live Photo",
            },
            { id: "skip", label: "Skip Live Photos", hint: "Live Photos are left as they are" },
            {
              id: "remove_motion",
              label: "Remove the motion",
              hint: "The photo is compressed and its clip is moved with the original (or deleted when originals are not kept)",
            },
          ]}
        />
        {keepClipDisabledReason && (
          <span className="text-2xs text-muted-foreground/70">
            {fellBack ? "Switched to Skip Live Photos. " : ""}
            {keepClipDisabledReason}
          </span>
        )}
      </div>
    </TooltipProvider>
  );
}
