import { useRef, type Ref } from "react";
import { Maximize2, X } from "lucide-react";
import { formatDuration } from "@/lib/format";
import { isPlayPauseKey } from "@/lib/audio/keys";
import type { PlayerView } from "@/types/audioPlayer";
import { RepeatButton, SpeedButton, VolumeSlider } from "./AudioControls";
import { AudioTransport, ICON_BUTTON } from "./AudioTransport";
import { Waveform } from "./Waveform";
import { audioBoundary } from "@/lib/audio/boundary";
import { TapHint } from "@/components/TapHint";

const time = (s: number) => (s > 0 ? formatDuration(s) : "0:00");

/**
 * The persistent player: the waveform across the top, then title, transport and the speed,
 * repeat, volume and expand controls. Space on the waveform or the dock itself plays or pauses;
 * buttons and inputs keep their own Space.
 */
export function AudioDock({
  view,
  onExpand,
  expandRef,
}: {
  view: PlayerView;
  /** Called with the waveform's box, so the full-screen player can grow out of it. */
  onExpand: (waveRect: DOMRect | null) => void;
  expandRef: Ref<HTMLButtonElement>;
}) {
  const wave = useRef<HTMLDivElement>(null);
  return (
    <section
      aria-label="Audio player"
      tabIndex={-1}
      onKeyDown={(e) => {
        if (!isPlayPauseKey(e)) return;
        e.preventDefault();
        // Holding Space repeats keydown: toggle once.
        if (!e.repeat) view.onToggle();
      }}
      // On the desktop layout the dock is the bottom of the screen; on phones the bar below is.
      className="border-t border-border bg-card/95 px-safe-4 pb-2 pt-2 outline-hidden backdrop-blur md:pb-safe-2"
    >
      <div className="flex items-center gap-3 text-2xs tabular-nums text-muted-foreground">
        <span className="w-10 text-right">{time(view.position)}</span>
        <div ref={wave} className="min-w-0 flex-1">
          <Waveform
            peaks={view.peaks}
            position={view.position}
            duration={view.duration}
            subscribe={view.subscribe}
            onSeek={view.onSeekFraction}
            onBoundary={(direction, already) => audioBoundary(view, direction, already)}
            onScrubStart={view.onScrubStart}
            onScrubEnd={view.onScrubEnd}
          />
        </div>
        <span className="w-10">{time(view.duration)}</span>
        {/* In the dock's top corner: the controls row below has no room left on a phone. */}
        <button
          type="button"
          aria-label="Close player"
          onClick={view.onStop}
          className={ICON_BUTTON}
        >
          <X className="size-4" />
        </button>
      </div>
      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 md:flex-nowrap">
        <div className="min-w-0 basis-full md:w-[30%] md:basis-auto md:flex-none">
          <TapHint content={view.entry.relPath}>
            <p className="truncate text-sm font-semibold" title={view.entry.relPath}>
              {view.entry.name}
            </p>
          </TapHint>
          {view.failed && (
            <p role="alert" className="truncate text-2xs text-destructive">
              Couldn't play this file
            </p>
          )}
        </div>
        <div className="flex md:flex-1 md:justify-center">
          <AudioTransport view={view} />
        </div>
        <div className="flex items-center justify-end gap-1 md:w-[30%]">
          <SpeedButton view={view} />
          <RepeatButton view={view} />
          <VolumeSlider view={view} className="hidden md:flex" />
          <button
            ref={expandRef}
            type="button"
            aria-label="Open full-screen player"
            onClick={() => onExpand(wave.current?.getBoundingClientRect() ?? null)}
            className={ICON_BUTTON}
          >
            <Maximize2 className="size-4" />
          </button>
        </div>
      </div>
    </section>
  );
}
