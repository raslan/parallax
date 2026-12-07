import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { useFocusTrap } from "@/hooks/useFocusTrap";
import { FavoriteStar } from "@/components/observatory/FavoriteStar";
import { FeedChrome } from "@/components/observatory/FeedChrome";
import { FeedToggle } from "@/components/observatory/FeedToggle";
import { TapHint } from "@/components/TapHint";
import { Filmstrip } from "@/components/observatory/Filmstrip";
import { HOLD_MS, LivePhoto, LiveToggle } from "@/components/observatory/LivePhoto";
import { PausedPlayButton } from "@/components/observatory/PausedPlayButton";
import { ViewerVideo } from "@/components/observatory/ViewerVideo";
import { useFeedStep } from "@/hooks/observatory/useFeedStep";
import { useLiveClip } from "@/hooks/observatory/useLiveClip";
import { useMediaFocus } from "@/hooks/observatory/useMediaFocus";
import { useViewerOverlay } from "@/hooks/observatory/useViewerOverlay";
import { flipFrom } from "@/lib/flip";
import { fileUrl } from "@/lib/observatoryMedia";
import { swipeStep } from "@/lib/observatorySwipe";
import { cn } from "@/lib/utils";
import type { ObsEntry } from "@/types/observatory";

const OPEN_MS = 240;
const CLOSE_MS = 180;
// The player owns these keys and drags (seek, volume); the viewer must not also navigate.
// `[data-ob-player]` wraps the video player: Video.js 10's skin carries no `.video-js` class.
const OWN_KEYS = "input, [role='slider'], video, [data-ob-player]";
const OWN_TOUCH = "[role='slider'], input, [data-ob-player]";
// On a touch screen the video fills the width, so a swipe across it must navigate: only the
// player's own control surfaces (`[data-interactive]` is its control bar) keep their drags.
const OWN_TOUCH_COARSE = "[role='slider'], [role^='menu'], input, [data-interactive]";
/** Seconds from an edge that count as being at it. */
const EDGE_S = 0.5;
/** Seconds an arrow seeks in the viewer (audio's waveform uses the same step). */
const KEY_SEEK_S = 5;
/** Feed's video fills the screen; the viewer's default leaves room for its bars. */
const FEED_VIDEO_FIT = "[&_video]:max-h-dvh";

/**
 * The grid tile of an entry, when it is mounted (a virtualised row may be off screen). The last
 * match wins: a viewer opened from the search modal should return to the modal's tile, which
 * comes after the page's own.
 */
function findTile(relPath: string): HTMLElement | null {
  let found: HTMLElement | null = null;
  for (const el of document.querySelectorAll<HTMLElement>("[data-ob-entry]")) {
    if (el.dataset.obEntry === relPath) found = el;
  }
  return found;
}

/**
 * Photos and videos in one full-screen viewer. Opens by growing out of the clicked thumbnail
 * and closes back into it (a plain fade under reduced motion); Escape closes and focus returns
 * to the thumbnail. On a touch screen the media runs edge to edge and a tap shows or hides the
 * controls over it. Nothing here changes a file.
 */
export function ViewerModal(props: {
  entries: ObsEntry[];
  index: number;
  onIndexChange: (index: number) => void;
  onClose: () => void;
  /** Adds the favorite star to the header. */
  onToggleFavorite?: (entry: ObsEntry) => void;
  /** The library the entries belong to. */
  rootId: number;
  /** Feed: the full-screen variant that pages with a vertical swipe. */
  feed?: boolean;
  /** Offers the Feed toggle (in both variants) and says what it switches to. */
  onFeedChange?: (on: boolean) => void;
  /** Feed's folder line for the file at `index`: its name and what tapping it does. */
  getFolder?: (index: number) => { label: string; onOpen: () => void } | null;
}) {
  const entry = props.entries[props.index];
  return entry ? <ViewerBody {...props} entry={entry} /> : null;
}

function ViewerBody({
  entries,
  index,
  entry,
  onIndexChange,
  onClose,
  onToggleFavorite,
  rootId,
  feed = false,
  onFeedChange,
  getFolder,
}: {
  entries: ObsEntry[];
  index: number;
  entry: ObsEntry;
  onIndexChange: (index: number) => void;
  onClose: () => void;
  onToggleFavorite?: (entry: ObsEntry) => void;
  rootId: number;
  feed?: boolean;
  onFeedChange?: (on: boolean) => void;
  getFolder?: (index: number) => { label: string; onOpen: () => void } | null;
}) {
  const { claim, registerPause } = useMediaFocus();
  const dialog = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const latest = useRef(entry.relPath);
  const closing = useRef(false);
  // A one-finger touch that may become a swipe.
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  // When the finger went down, and whether it stayed long enough to be a hold rather than a tap.
  const touchedAt = useRef(0);
  const held = useRef(false);
  const overlay = useViewerOverlay();
  // A press that starts on the backdrop: only a still click (not a drag or a swipe) closes.
  const press = useRef<{ x: number; y: number } | null>(null);
  // A swipe navigates; the click a browser may dispatch afterwards must not also close.
  const suppressClick = useRef(false);
  const titleId = useId();
  // Feed opens and closes with a plain fade: it often starts at a file with no tile to grow from.
  const openedInFeed = useRef(feed);
  // The swipe that steps: sideways in the viewer, vertical in Feed.
  const axis = feed ? "y" : "x";

  useEffect(() => {
    latest.current = entry.relPath;
  }, [entry.relPath]);

  // Capture the opener before the dialog takes focus; restore to the tile, else the opener,
  // else any mounted tile, when the viewer goes away.
  useLayoutEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (panel.current) {
      const from = openedInFeed.current ? null : findTile(latest.current);
      flipFrom(from?.getBoundingClientRect() ?? null, panel.current, { duration: OPEN_MS });
    }
    dialog.current?.focus({ preventScroll: true });
    return () => {
      const back =
        findTile(latest.current) ??
        (opener?.isConnected ? opener : null) ??
        document.querySelector<HTMLElement>("[data-ob-entry]");
      back?.focus({ preventScroll: true });
    };
  }, []);

  const clip = useLiveClip(entry, rootId);
  const [livePlaying, setLivePlaying] = useState<string | null>(null);
  const playing = clip !== null && livePlaying === entry.relPath;
  const setPlaying = useCallback((on: boolean) => setLivePlaying(on ? latest.current : null), []);

  useEffect(() => {
    if (entry.kind === "video" || playing) claim("video");
  }, [entry.kind, entry.relPath, playing, claim]);

  useEffect(
    () =>
      registerPause("video", () =>
        dialog.current?.querySelectorAll("video").forEach((v) => v.pause()),
      ),
    [registerPause],
  );

  const close = useCallback(() => {
    if (closing.current) return;
    closing.current = true;
    const to = feed ? null : findTile(latest.current);
    const anim = panel.current
      ? flipFrom(to?.getBoundingClientRect() ?? null, panel.current, {
          duration: CLOSE_MS,
          reverse: true,
        })
      : null;
    if (anim) anim.finished.then(onClose, onClose);
    else onClose();
  }, [onClose, feed]);

  const go = useCallback(
    (to: number) => {
      if (to >= 0 && to < entries.length) onIndexChange(to);
    },
    [entries.length, onIndexChange],
  );
  useFeedStep({ enabled: feed, index, count: entries.length, panel, go });

  /**
   * With a mouse, close only on a genuine backdrop click: the target must be outside the media
   * itself (the picture's own box, or a video's player box, so the letterbox around a portrait
   * photo is backdrop), outside the bars (title, counters, filmstrip) and outside every control;
   * and the press must be a still click with no text selected, so a swipe or a drag that ends on
   * the backdrop never closes it.
   *
   * On a touch screen the media fills the stage, so nothing there closes: a tap on it shows or
   * hides the controls over it (a tap on the video itself is the player's to handle).
   */
  const onClick = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (suppressClick.current) {
      suppressClick.current = false;
      return;
    }
    const from = press.current;
    press.current = null;
    if (closing.current) return;
    if (window.getSelection()?.toString()) return;
    const target = e.target;
    if (!(target instanceof Element)) return;
    if (overlay.touch) {
      const onStage =
        target.closest("[data-ob-stage]") &&
        !target.closest("button, a, input, [role='slider'], [data-ob-player]");
      if (onStage && !held.current) overlay.show(!overlay.shown);
      return;
    }
    // Feed is edge to edge: there is no backdrop to click (the X, Escape and the folder close it).
    if (feed) return;
    const media =
      panel.current?.querySelectorAll<HTMLElement>("img, video, [data-ob-player]") ?? [];
    if ([...media].some((m) => m.contains(target))) return;
    if (
      target.closest("[data-ob-overlay]") ||
      target.closest("button, a, input, [role='slider'], [data-ob-player]")
    ) {
      return;
    }
    if (from && Math.hypot(e.clientX - from.x, e.clientY - from.y) > 8) return;
    close();
  };

  useFocusTrap(dialog, { onEscape: close });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" || e.key === "Tab") return;
      const t = e.target;
      // At a playback boundary the arrows pause, then step files; everywhere else the player
      // owns them. Captured, so Video.js never also seeks past the edge.
      const media =
        t instanceof HTMLElement
          ? t.closest("[data-ob-player]")?.querySelector<HTMLMediaElement>("video, audio")
          : null;
      const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
      if (
        media &&
        media.duration > 0 &&
        step !== 0 &&
        !(
          t instanceof HTMLElement &&
          t.closest("input, select, textarea, button, a[href], [role='slider'], [role^='menu']")
        )
      ) {
        // The viewer owns the arrows for video: 5 s steps (matching audio), and at an edge the
        // boundary rule. Video.js would otherwise seek 10 s.
        e.preventDefault();
        e.stopPropagation();
        const atEdge =
          step === 1 ? media.currentTime >= media.duration - EDGE_S : media.currentTime <= EDGE_S;
        if (atEdge) {
          if (!media.paused) media.pause();
          else if (!e.repeat) go(index + step);
        } else {
          media.currentTime = Math.min(
            media.duration,
            Math.max(0, media.currentTime + step * KEY_SEEK_S),
          );
        }
        return;
      }
      if (t instanceof HTMLElement && t.closest(OWN_KEYS)) return;
      if (e.key === "ArrowLeft") go(index - 1);
      else if (e.key === "ArrowRight") go(index + 1);
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [close, go, index]);

  /** An arrow's click; on touch the arrows stay up, ready for the next step. */
  const step = (to: number) => {
    overlay.setPressing(false);
    if (overlay.touch) overlay.show(true);
    go(to);
  };

  const arrow = cn(
    "touch-target absolute top-1/2 z-10 -translate-y-1/2 rounded-full bg-black/50 p-2 text-white transition-opacity hover:bg-black/70 disabled:opacity-30 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
    // Hidden but still there for a screen reader, and shown by keyboard focus; a tap passes
    // through to the media.
    overlay.hidden && "pointer-events-none opacity-0 disabled:opacity-0 focus-visible:opacity-100",
  );

  return (
    <div
      ref={dialog}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      tabIndex={-1}
      className={cn(
        "fixed inset-0 z-50 flex animate-fade-in flex-col px-safe-0 outline-hidden",
        feed ? "bg-black" : "bg-black/90",
      )}
      onClick={onClick}
      onPointerDownCapture={(e) => {
        const t = e.target;
        overlay.setPressing(t instanceof Element && t.closest("[data-ob-step]") !== null);
      }}
      onPointerCancel={() => overlay.setPressing(false)}
      onMouseDown={(e) => {
        press.current = { x: e.clientX, y: e.clientY };
      }}
      onTouchStart={(e) => {
        const t = e.target;
        const t0 = e.touches[0];
        const own =
          t instanceof HTMLElement && t.closest(overlay.touch ? OWN_TOUCH_COARSE : OWN_TOUCH);
        touchedAt.current = Date.now();
        held.current = false;
        if (e.touches.length === 1 && t0) press.current = { x: t0.clientX, y: t0.clientY };
        touchStart.current =
          e.touches.length === 1 && t0 && !own ? { x: t0.clientX, y: t0.clientY } : null;
      }}
      // The video player counts any quick pointer release as a tap, however far the finger went,
      // and would show its controls after a swipe: the end of a swipe stays here.
      onPointerUpCapture={(e) => {
        if (overlay.touch && touchStart.current && swipeStep(touchStart.current, e, axis) !== 0) {
          e.stopPropagation();
        }
      }}
      onTouchEnd={(e) => {
        held.current = Date.now() - touchedAt.current >= HOLD_MS;
        const from = touchStart.current;
        touchStart.current = null;
        const t0 = e.changedTouches[0];
        if (!from || !t0) return;
        const step = swipeStep(from, t0, axis);
        if (step !== 0) {
          // The click a browser may dispatch after this swipe must not also close the viewer.
          suppressClick.current = true;
          window.setTimeout(() => {
            suppressClick.current = false;
          }, 400);
          go(index + step);
        }
      }}
    >
      {!feed && (
        <div
          data-ob-overlay
          className="flex shrink-0 items-center justify-between gap-4 px-4 pb-3 pt-safe-3"
        >
          {/* The tiles and the filmstrip open or select on a tap, so the full name is read here. */}
          <TapHint content={entry.relPath}>
            <p
              id={titleId}
              className="truncate text-sm font-medium text-white"
              title={entry.relPath}
            >
              {entry.name}
            </p>
          </TapHint>
          <div className="flex shrink-0 items-center gap-3">
            {clip && <LiveToggle playing={playing} onToggle={() => setPlaying(!playing)} />}
            {onToggleFavorite && (
              <FavoriteStar
                favorite={entry.favorite}
                label={entry.name}
                onToggle={() => onToggleFavorite(entry)}
                className="text-white"
              />
            )}
            {onFeedChange && <FeedToggle on={false} onToggle={() => onFeedChange(true)} />}
            <button
              type="button"
              onClick={close}
              aria-label="Close viewer"
              className="touch-target text-white/70 transition-colors hover:text-white focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>
      )}

      <div
        data-ob-stage
        // With a mouse the arrows sit beside the media; on touch they lie over it. Feed takes
        // every touch itself (it pages on a vertical swipe) and fills the screen.
        className={cn(
          "relative flex min-h-0 flex-1 items-center justify-center",
          feed ? "touch-none" : "touch-pan-y",
          !overlay.touch && !feed && "px-14",
        )}
      >
        {!feed && (
          <button
            type="button"
            aria-label="Previous"
            data-ob-step
            disabled={index === 0}
            onClick={() => step(index - 1)}
            className={`${arrow} left-3`}
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
        )}
        <div
          ref={panel}
          className={
            entry.kind === "video"
              ? // A block the player fills; a flex box would shrink it to nothing.
                cn("w-full", !overlay.touch && !feed && "max-w-5xl")
              : // A definite height: a content-sized wrapper makes the photo's max-height
                // resolve to none, so a tall photo overflowed above the title bar.
                "flex h-full w-full items-center justify-center"
          }
        >
          {entry.kind === "video" ? (
            <ViewerVideo
              key={entry.relPath}
              entry={entry}
              rootId={rootId}
              tapControls={overlay.tapControls}
              videoClassName={feed ? FEED_VIDEO_FIT : undefined}
            />
          ) : clip ? (
            <LivePhoto
              key={entry.relPath}
              entry={entry}
              clip={clip}
              rootId={rootId}
              playing={playing}
              onPlayingChange={setPlaying}
            />
          ) : (
            <img
              key={entry.relPath}
              src={fileUrl(entry.relPath, rootId)}
              alt={entry.name}
              decoding="async"
              className="max-h-full max-w-full object-contain"
            />
          )}
        </div>
        {!feed && (
          <button
            type="button"
            aria-label="Next"
            data-ob-step
            disabled={index === entries.length - 1}
            onClick={() => step(index + 1)}
            className={`${arrow} right-3`}
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        )}
        {feed && (
          <>
            <FeedChrome
              entry={entry}
              titleId={titleId}
              folder={getFolder?.(index) ?? null}
              live={clip && <LiveToggle playing={playing} onToggle={() => setPlaying(!playing)} />}
              onToggleFavorite={onToggleFavorite}
              onFeedChange={onFeedChange}
              onClose={close}
            />
            <PausedPlayButton root={panel} />
          </>
        )}
      </div>

      {!feed && (
        <div data-ob-overlay className="shrink-0 pb-safe-0">
          <p className="text-center text-xs text-white/70">
            {index + 1} of {entries.length}
          </p>
          <Filmstrip entries={entries} index={index} rootId={rootId} onSelect={go} />
        </div>
      )}
    </div>
  );
}
