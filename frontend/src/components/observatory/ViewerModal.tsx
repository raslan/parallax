import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { ChevronLeft, ChevronRight, Loader2, X } from "lucide-react";
import { Filmstrip } from "@/components/observatory/Filmstrip";
import { useMediaFocus } from "@/hooks/observatory/useMediaFocus";
import { useVideoSource } from "@/hooks/useVideoSource";
import { observatoryApi } from "@/lib/api";
import { flipFrom } from "@/lib/flip";
import type { ObsEntry } from "@/types/observatory";

// Video.js and its skin load on first open so they stay out of the main bundle.
const VideoJsPlayer = lazy(() => import("@/components/VideoJsPlayer"));

const OPEN_MS = 240;
const CLOSE_MS = 180;
const SWIPE_PX = 50;

const spinner = (
  <div className="flex justify-center py-24">
    <Loader2 className="h-6 w-6 animate-spin text-white/70" aria-label="Loading" />
  </div>
);

/** The grid tile of an entry, when it is mounted (a virtualised row may be off screen). */
function findTile(relPath: string): HTMLElement | null {
  for (const el of document.querySelectorAll<HTMLElement>("[data-ob-entry]")) {
    if (el.dataset.obEntry === relPath) return el;
  }
  return null;
}

function VideoStage({ entry }: { entry: ObsEntry }) {
  const { status, hlsUrl } = useVideoSource({
    path: entry.relPath,
    streamUrl: observatoryApi.fileUrl(entry.relPath),
    prepareFn: observatoryApi.streamPrepare,
    statusFn: observatoryApi.streamStatus,
  });
  if (status === "checking" || status === "running") return spinner;
  return (
    <Suspense fallback={spinner}>
      <VideoJsPlayer
        streamUrl={observatoryApi.fileUrl(entry.relPath)}
        hlsUrl={hlsUrl}
        tracks={[]}
      />
    </Suspense>
  );
}

/**
 * Photos and videos in one full-screen viewer. Opens by growing out of the clicked thumbnail
 * and closes back into it (a plain fade under reduced motion); Escape closes and focus returns
 * to the thumbnail. Nothing here changes a file.
 */
export function ViewerModal(props: {
  entries: ObsEntry[];
  index: number;
  onIndexChange: (index: number) => void;
  onClose: () => void;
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
}: {
  entries: ObsEntry[];
  index: number;
  entry: ObsEntry;
  onIndexChange: (index: number) => void;
  onClose: () => void;
}) {
  const { claim, registerPause } = useMediaFocus();
  const dialog = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const latest = useRef(entry.relPath);
  const closing = useRef(false);
  const touchX = useRef<number | null>(null);

  useEffect(() => {
    latest.current = entry.relPath;
  }, [entry.relPath]);

  useLayoutEffect(() => {
    if (panel.current) {
      flipFrom(findTile(latest.current)?.getBoundingClientRect() ?? null, panel.current, {
        duration: OPEN_MS,
      });
    }
    dialog.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    return () => (findTile(latest.current) ?? before)?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    if (entry.kind === "video") claim("video");
  }, [entry.kind, entry.relPath, claim]);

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
    const anim = panel.current
      ? flipFrom(findTile(latest.current)?.getBoundingClientRect() ?? null, panel.current, {
          duration: CLOSE_MS,
          reverse: true,
        })
      : null;
    if (anim) anim.finished.then(onClose, onClose);
    else onClose();
  }, [onClose]);

  const go = useCallback(
    (to: number) => {
      if (to >= 0 && to < entries.length) onIndexChange(to);
    },
    [entries.length, onIndexChange],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
      const t = e.target;
      if (t instanceof HTMLElement && t.matches("input, [role='slider']")) return;
      if (e.key === "ArrowLeft") go(index - 1);
      else if (e.key === "ArrowRight") go(index + 1);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [close, go, index]);

  const arrow =
    "absolute top-1/2 z-10 -translate-y-1/2 rounded-full bg-black/50 p-2 text-white transition-opacity hover:bg-black/70 disabled:opacity-30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring touch:opacity-100";

  return (
    <div
      ref={dialog}
      role="dialog"
      aria-modal="true"
      aria-label={entry.name}
      tabIndex={-1}
      className="fixed inset-0 z-50 flex animate-fade-in flex-col bg-black/90 outline-none"
      onTouchStart={(e) => {
        touchX.current = e.touches.length === 1 ? (e.touches[0]?.clientX ?? null) : null;
      }}
      onTouchEnd={(e) => {
        const from = touchX.current;
        touchX.current = null;
        if (from === null) return;
        const end = e.changedTouches[0]?.clientX;
        if (end === undefined) return;
        const dx = end - from;
        if (Math.abs(dx) >= SWIPE_PX) go(index + (dx < 0 ? 1 : -1));
      }}
    >
      <div className="flex shrink-0 items-center justify-between gap-4 px-4 py-3">
        <p className="truncate text-sm font-medium text-white" title={entry.relPath}>
          {entry.name}
        </p>
        <button
          type="button"
          onClick={close}
          aria-label="Close viewer"
          className="shrink-0 text-white/70 transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <div className="relative flex min-h-0 flex-1 items-center justify-center px-14">
        <button
          type="button"
          aria-label="Previous"
          disabled={index === 0}
          onClick={() => go(index - 1)}
          className={`${arrow} left-3`}
        >
          <ChevronLeft className="h-5 w-5" />
        </button>
        <div
          ref={panel}
          className={
            entry.kind === "video"
              ? "w-full max-w-5xl"
              : "flex max-h-full max-w-full items-center justify-center"
          }
        >
          {entry.kind === "video" ? (
            <VideoStage key={entry.relPath} entry={entry} />
          ) : (
            <img
              key={entry.relPath}
              src={observatoryApi.fileUrl(entry.relPath)}
              alt={entry.name}
              className="max-h-full max-w-full object-contain"
            />
          )}
        </div>
        <button
          type="button"
          aria-label="Next"
          disabled={index === entries.length - 1}
          onClick={() => go(index + 1)}
          className={`${arrow} right-3`}
        >
          <ChevronRight className="h-5 w-5" />
        </button>
      </div>

      <div className="shrink-0">
        <p className="text-center text-xs text-white/70">
          {index + 1} of {entries.length}
        </p>
        <Filmstrip entries={entries} index={index} onSelect={go} />
      </div>
    </div>
  );
}
