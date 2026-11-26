import { useCallback, useEffect, useId, useLayoutEffect, useRef, type RefObject } from "react";
import { X } from "lucide-react";
import { flipFrom } from "@/lib/flip";
import { formatDuration } from "@/lib/format";
import { isPlayPauseKey } from "@/lib/audio/keys";
import { BOOST_MAX, BOOST_MIN, BOOST_STEP } from "@/lib/audio/prefs";
import type { PlayerView } from "@/types/audioPlayer";
import { RepeatButton, SpeedButton, VolumeSlider } from "./AudioControls";
import { AudioTransport, ICON_BUTTON } from "./AudioTransport";
import { Waveform } from "./Waveform";

const OPEN_MS = 260;
const CLOSE_MS = 200;
const FOCUSABLE = "button:not(:disabled), input, [tabindex='0']";

const time = (s: number) => (s > 0 ? formatDuration(s) : "0:00");

/**
 * The player at full size: a big seekable waveform that grows out of the dock's waveform (and
 * shrinks back into it; a plain fade under reduced motion), transport, speed, repeat, volume and
 * the boost slider. Escape closes, Tab stays inside, and focus returns to the expand button.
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

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        close();
        return;
      }
      if (e.key !== "Tab" || !dialog.current) return;
      const items = [...dialog.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (!first || !last) return;
      if (e.shiftKey && (active === first || active === dialog.current)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      } else if (!dialog.current.contains(active)) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
    };
  }, [close]);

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
      <div className="flex shrink-0 justify-end px-4 py-3">
        <button type="button" aria-label="Close player" onClick={close} className={ICON_BUTTON}>
          <X className="size-5" />
        </button>
      </div>
      <div className="mx-auto flex min-h-0 w-full max-w-3xl flex-1 flex-col justify-center gap-6 overflow-y-auto px-6 pb-10 text-center">
        <div>
          <h2 id={titleId} className="text-3xl font-light tracking-tight">
            {view.entry.name}
          </h2>
          {folder && <p className="mt-1.5 text-xs text-muted-foreground">{folder}</p>}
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
              onScrubStart={view.onScrubStart}
              onScrubEnd={view.onScrubEnd}
              bars={240}
              className="h-32 rounded-(--ob-radius-card)"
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
          <label className="flex items-center gap-2 text-muted-foreground">
            Boost
            <input
              type="range"
              aria-label="Boost"
              min={BOOST_MIN}
              max={BOOST_MAX}
              step={BOOST_STEP}
              value={view.boost}
              aria-valuetext={`${view.boost} percent`}
              onChange={(e) => view.onBoost(Number(e.target.value))}
              className="h-1 w-24 cursor-pointer accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            <span className="w-10 text-left tabular-nums">{view.boost}%</span>
            {/* Above 100 the output runs through a limiter, so peaks never clip. */}
            <span className="w-12 text-left text-xs">{view.boost > 100 ? "limited" : ""}</span>
          </label>
        </div>
      </div>
    </div>
  );
}
