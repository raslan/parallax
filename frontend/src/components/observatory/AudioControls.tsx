import { Repeat, Repeat1, Volume2, VolumeX } from "lucide-react";
import { cn } from "@/lib/utils";
import type { PlayerView } from "@/types/audioPlayer";
import { ICON_BUTTON } from "./AudioTransport";
import { LabeledSlider } from "./LabeledSlider";

const REPEAT_LABEL = { off: "off", queue: "list", one: "one" } as const;

/** The speed button: cycles the speeds and shows the current one. */
export function SpeedButton({ view }: { view: PlayerView }) {
  return (
    <button
      type="button"
      aria-label={`Playback speed ${view.speed}x`}
      onClick={view.onCycleSpeed}
      className={cn(ICON_BUTTON, "w-auto min-w-9 px-2 text-xs tabular-nums")}
    >
      {view.speed}×
    </button>
  );
}

/** The repeat button: off, the whole list, or this file. */
export function RepeatButton({ view }: { view: PlayerView }) {
  const Icon = view.repeat === "one" ? Repeat1 : Repeat;
  return (
    <button
      type="button"
      aria-label={`Repeat: ${REPEAT_LABEL[view.repeat]}`}
      aria-pressed={view.repeat !== "off"}
      onClick={view.onCycleRepeat}
      className={cn(ICON_BUTTON, view.repeat !== "off" && "text-primary hover:text-primary")}
    >
      <Icon className="size-4" />
    </button>
  );
}

/** Volume, 0 to 100. Nothing where the platform ignores it. */
export function VolumeSlider({ view, className }: { view: PlayerView; className?: string }) {
  if (!view.volumeSettable) return null;
  const Icon = view.volume === 0 ? VolumeX : Volume2;
  return (
    <div className={cn("flex items-center gap-2 text-muted-foreground", className)}>
      <Icon className="size-4 shrink-0" aria-hidden />
      <LabeledSlider
        label="Volume"
        valueText={`${view.volume} percent`}
        min={0}
        max={100}
        step={1}
        value={view.volume}
        onChange={view.onVolume}
        className="w-24"
      />
    </div>
  );
}
