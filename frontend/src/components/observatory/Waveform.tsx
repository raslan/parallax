import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { formatDuration } from "@/lib/format";
import type { Sink } from "@/lib/audio/engine";
import { SEEK_TAIL } from "@/lib/audio/engine";
import { cn } from "@/lib/utils";

/** Seconds moved by the arrow keys on the focused waveform. */
const KEY_SEEK_S = 5;
/** Seconds from an edge that count as being at it. The end allows the engine's seek tail, since
 * a seek to the end parks there and the next press must read as "already at the end". */
const EDGE_S = 0.5;
const END_EDGE_S = Math.max(EDGE_S, SEEK_TAIL);
/** Height of a placeholder bar, as a share of the track. */
const FLAT = 0.06;
/**
 * Horizontal space per bar. The bar count follows the width (not a fixed count), so a wide
 * window gets more bars and never fatter ones.
 */
const BAR_PITCH_PX = 4;
const MIN_BARS = 12;
/** The server sends 1024 peaks; more bars than that would only repeat them. */
const MAX_BARS = 1024;
/** Share of a bar's slot that is drawn; the rest is the gap. */
const BAR_FILL = 0.65;

/** How many bars fit `widthPx`; `fallback` until the width is known. */
function barCount(widthPx: number, fallback: number): number {
  if (!Number.isFinite(widthPx) || widthPx <= 0) return fallback;
  return Math.min(MAX_BARS, Math.max(MIN_BARS, Math.floor(widthPx / BAR_PITCH_PX)));
}

/** Max of each bucket group, scaled 0..1. Flat (null, empty or constant) peaks give null. */
function toBars(peaks: number[] | null, count: number): number[] | null {
  if (!peaks || peaks.length === 0) return null;
  const lo = Math.min(...peaks);
  const hi = Math.max(...peaks);
  if (hi === lo) return null;
  return Array.from({ length: count }, (_, i) => {
    const from = Math.floor((i * peaks.length) / count);
    const to = Math.max(from + 1, Math.floor(((i + 1) * peaks.length) / count));
    let m = 0;
    for (let j = from; j < to; j++) m = Math.max(m, peaks[j] ?? 0);
    return Math.max(FLAT, m / 255);
  });
}

/** The SVG path of the bars, centred, one vertical stroke each. */
function barsToPath(bars: number[]): string {
  return bars.map((h, i) => `M${i + 0.5} ${50 - h * 50}V${50 + h * 50}`).join("");
}

function BarPath({ d, count }: { d: string; count: number }) {
  return (
    <svg
      viewBox={`0 0 ${count} 100`}
      preserveAspectRatio="none"
      aria-hidden
      className="absolute inset-0 size-full"
    >
      <path d={d} stroke="currentColor" strokeWidth={BAR_FILL} fill="none" strokeLinecap="round" />
    </svg>
  );
}

/**
 * Amplitude bars with a played fill and a playhead. The playhead moves by direct DOM writes from
 * `subscribe` (transform and clip only, no re-render per frame). With `onSeek` it is a slider:
 * click or drag to seek, arrows move 5 s. Missing or failed peaks draw a flat line. The bar
 * count fits the width at a fixed pitch (`bars` is only the count before it is measured).
 */
export function Waveform({
  peaks,
  position,
  duration,
  subscribe,
  onSeek,
  onBoundary,
  onScrubStart,
  onScrubEnd,
  bars = 120,
  label = "Seek",
  className,
}: {
  peaks: number[] | null;
  position: number;
  duration: number;
  subscribe?: (sink: Sink) => () => void;
  /** Fraction 0..1. Without it the waveform is decoration. */
  onSeek?: (fraction: number) => void;
  /**
   * An arrow that would push past a boundary: the playhead is already at it (`already`) or the
   * caller should take it there. The caller decides pause vs previous/next.
   */
  onBoundary?: (direction: "prev" | "next", already: boolean) => void;
  onScrubStart?: () => void;
  onScrubEnd?: () => void;
  bars?: number;
  label?: string;
  className?: string;
}) {
  const fill = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  // Measuring the element is an external system: `bars` stands in until its width is known.
  const [fitted, setFitted] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = root.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const measure = () => setFitted(barCount(el.clientWidth, bars));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [bars]);
  const count = fitted ?? bars;
  // Built once per peaks and width, not per render: a playing row's position ticks re-render this.
  const { d, flat } = useMemo(() => {
    const heights = toBars(peaks, count);
    return {
      d: barsToPath(heights ?? Array.from({ length: count }, () => FLAT)),
      flat: heights === null,
    };
  }, [peaks, count]);

  const paint = (pos: number, dur: number) => {
    const p = dur > 0 ? Math.min(1, Math.max(0, pos / dur)) * 100 : 0;
    if (fill.current) fill.current.style.clipPath = `inset(0 ${100 - p}% 0 0)`;
    if (head.current) head.current.style.transform = `translateX(${p}%)`;
  };

  useLayoutEffect(() => {
    paint(position, duration);
  }, [position, duration]);

  useLayoutEffect(() => {
    if (!subscribe) return;
    const off = subscribe(paint);
    return () => {
      off();
      // A row that stops being current must not keep its old progress.
      paint(0, 0);
    };
  }, [subscribe]);

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // Primary button only: a right click must not start a scrub.
    if (!onSeek || duration <= 0 || e.button !== 0) return;
    e.stopPropagation();
    const el = e.currentTarget;
    el.setPointerCapture?.(e.pointerId);
    const at = (x: number) => {
      const r = el.getBoundingClientRect();
      if (r.width > 0) onSeek(Math.min(1, Math.max(0, (x - r.left) / r.width)));
    };
    let over = false;
    const finish = () => {
      if (over) return;
      over = true;
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", finish);
      el.removeEventListener("lostpointercapture", finish);
      onScrubEnd?.();
    };
    function move(ev: PointerEvent) {
      at(ev.clientX);
    }
    // A cancelled or lost gesture ends the scrub where it is: its coordinates are not a seek.
    function up(ev: PointerEvent) {
      at(ev.clientX);
      finish();
    }
    onScrubStart?.();
    at(e.clientX);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", finish);
    el.addEventListener("lostpointercapture", finish);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!onSeek || duration <= 0) return;
    const step = KEY_SEEK_S / duration;
    const now = position / duration;
    // A key that would run past an edge is the boundary's: stepping files stays there, never
    // silently clamps, so a held key cannot walk the queue.
    const beyondNext = e.key === "ArrowRight" && now + step >= 1;
    const beyondPrev = e.key === "ArrowLeft" && now - step <= 0;
    if ((beyondNext || beyondPrev) && onBoundary) {
      e.preventDefault();
      // A held arrow must not walk the queue; the first press still pauses or steps.
      if (e.repeat) return;
      onBoundary(
        beyondNext ? "next" : "prev",
        beyondNext ? position >= duration - END_EDGE_S : position <= EDGE_S,
      );
      return;
    }
    const to =
      e.key === "ArrowRight"
        ? now + step
        : e.key === "ArrowLeft"
          ? now - step
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? 1
              : null;
    if (to === null) return;
    e.preventDefault();
    onSeek(Math.min(1, Math.max(0, to)));
  };

  const slider = onSeek
    ? {
        role: "slider",
        tabIndex: 0,
        "aria-label": label,
        "aria-valuemin": 0,
        "aria-valuemax": Math.round(duration),
        "aria-valuenow": Math.round(position),
        "aria-valuetext": `${formatDuration(position) === "—" ? "0:00" : formatDuration(position)} of ${formatDuration(duration)}`,
        onPointerDown,
        onKeyDown,
      }
    : { "aria-hidden": true as const };

  return (
    <div
      {...slider}
      ref={root}
      data-flat={flat || undefined}
      data-ob-wave=""
      className={cn(
        "relative h-8 touch-none select-none overflow-hidden rounded-md text-foreground/30",
        onSeek &&
          "cursor-pointer focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
        className,
      )}
    >
      <BarPath d={d} count={count} />
      <div
        ref={fill}
        className="absolute inset-0 text-primary"
        style={{ clipPath: "inset(0 100% 0 0)" }}
      >
        <BarPath d={d} count={count} />
      </div>
      <div
        ref={head}
        data-playhead
        className="pointer-events-none absolute inset-y-0 left-0 w-full"
      >
        <div className="h-full w-0.5 bg-foreground" />
      </div>
    </div>
  );
}
