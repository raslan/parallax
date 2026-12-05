import { useCallback, useId, useLayoutEffect, useRef, type RefObject } from "react";
import { Minimize2, X } from "lucide-react";
import { useFocusTrap } from "@/hooks/useFocusTrap";
import { flipFrom } from "@/lib/flip";
import { formatDuration } from "@/lib/format";
import { isPlayPauseKey } from "@/lib/audio/keys";
import { BOOST_MAX, BOOST_MIN, BOOST_STEP } from "@/lib/audio/prefs";
import type { PlayerView } from "@/types/audioPlayer";
import { RepeatButton, SpeedButton, VolumeSlider } from "./AudioControls";
import { AudioTransport, ICON_BUTTON } from "./AudioTransport";
import { LabeledSlider } from "./LabeledSlider";
import { Waveform } from "./Waveform";
import { audioBoundary } from "@/lib/audio/boundary";

const OPEN_MS = 260;
const CLOSE_MS = 200;

const time = (s: number) => (s > 0 ? formatDuration(s) : "0:00");

/**
 * The player at full size: a big seekable waveform that grows out of the dock's waveform (and
 * shrinks back into it; a plain fade under reduced motion), transport, speed, repeat, volume and
 * the boost slider. Escape leaves full screen, Tab stays inside, and focus returns to the expand
 * button; the close button stops playback and takes the whole player away.
 */
export function FullScreenPlayer({
  view,
  fromRect,
  onClose,
  expandRef,
}: {
  view: PlayerView;
  /** The dock waveform's box to grow out of, null for a plain fade. */
  fromRect: DOMRect | null;
  onClose: () => void;
  expandRef: RefObject<HTMLButtonElement | null>;
}) {
  const dialog = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const closing = useRef(false);
  const titleId = useId();
  const folder = view.entry.relPath.split("/").slice(0, -1).join(" / ");

  useLayoutEffect(() => {
    if (stage.current) flipFrom(fromRect, stage.current, { duration: OPEN_MS });
    dialog.current?.focus({ preventScroll: true });
    return () => {
      // The button is owned by the dock and stays mounted; the latest node is the one to focus.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      expandRef.current?.focus({ preventScroll: true });
    };
  }, [fromRect, expandRef]);

  const close = useCallback(() => {
    if (closing.current) return;
    closing.current = true;
    const anim = stage.current
      ? flipFrom(fromRect, stage.current, { duration: CLOSE_MS, reverse: true })
      : null;
    if (anim) anim.finished.then(onClose, onClose);
    else onClose();
  }, [fromRect, onClose]);

  useFocusTrap(dialog, { onEscape: close });

  return (
    <div
      ref={dialog}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      tabIndex={-1}
      onKeyDown={(e) => {
        if (!isPlayPauseKey(e)) return;
        e.preventDefault();
        // Holding Space repeats keydown: toggle once.
        if (!e.repeat) view.onToggle();
      }}
      className="fixed inset-0 z-50 flex animate-fade-in flex-col bg-background outline-hidden"
    >
      <div className="flex shrink-0 justify-end gap-3 px-safe-4 pb-3 pt-safe-3 max-md:landscape:pb-1">
        <button
          type="button"
          aria-label="Exit full-screen player"
          onClick={close}
          className={ICON_BUTTON}
        >
          <Minimize2 className="size-5" />
        </button>
        <button
          type="button"
          aria-label="Close player"
          onClick={view.onStop}
          className={ICON_BUTTON}
        >
          <X className="size-5" />
        </button>
      </div>
      {/* Centred by auto margins, not `justify-center`: what is taller than a phone on its side
          must scroll from its top instead of losing it above the edge. */}
      <div className="mx-auto flex min-h-0 w-full max-w-3xl flex-1 flex-col gap-6 overflow-y-auto px-safe-6 pb-safe-10 text-center max-md:landscape:gap-3 max-md:landscape:pb-safe-4 [&>:first-child]:mt-auto [&>:last-child]:mb-auto">
        <div>
          <h2
            id={titleId}
            className="text-3xl font-light tracking-tight wrap-anywhere max-md:landscape:text-xl"
          >
            {view.entry.name}
          </h2>
          {folder && <p className="mt-1.5 text-xs text-muted-foreground wrap-anywhere">{folder}</p>}
          {view.failed && (
            <p role="alert" className="mt-1.5 text-xs text-destructive">
              Couldn't play this file
            </p>
          )}
        </div>
        <div>
          <div ref={stage}>
            <Waveform
              peaks={view.peaks}
              position={view.position}
              duration={view.duration}
              subscribe={view.subscribe}
              onSeek={view.onSeekFraction}
              onBoundary={(direction, already) => audioBoundary(view, direction, already)}
              onScrubStart={view.onScrubStart}
              onScrubEnd={view.onScrubEnd}
              bars={240}
              className="h-32 rounded-(--ob-radius-card) max-md:landscape:h-16"
            />
          </div>
          <div className="mt-2 flex justify-between text-xs tabular-nums text-muted-foreground">
            <span>{time(view.position)}</span>
            <span>{time(view.duration)}</span>
          </div>
        </div>
        <div className="flex justify-center">
          <AudioTransport view={view} large />
        </div>
        <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-3 text-sm">
          <SpeedButton view={view} />
          <RepeatButton view={view} />
          <VolumeSlider view={view} />
          <div className="flex items-center gap-2 text-muted-foreground">
            <span aria-hidden>Boost</span>
            <LabeledSlider
              label="Boost"
              valueText={`${view.boost} percent`}
              min={BOOST_MIN}
              max={BOOST_MAX}
              step={BOOST_STEP}
              value={view.boost}
              onChange={view.onBoost}
              className="w-24"
            />
            <span className="w-10 text-left tabular-nums">{view.boost}%</span>
            {/* Above 100 the output runs through a limiter, so peaks never clip. */}
            <span className="w-12 text-left text-xs">{view.boost > 100 ? "limited" : ""}</span>
          </div>
          {/* The platforms that ignore the volume are the ones that may stop Web Audio on lock. */}
          {!view.volumeSettable && (
            <p className="basis-full text-xs text-muted-foreground">
              Boost may stop playback when the screen locks.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
