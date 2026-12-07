import { useCallback, useSyncExternalStore, type RefObject } from "react";

const EVENTS = ["play", "pause", "ended", "emptied"] as const;

const firstVideo = (root: RefObject<HTMLElement | null>) =>
  root.current?.querySelector("video") ?? null;

/**
 * Whether the first <video> under `root` is paused, and a way to start it. The player loads
 * lazily, so its <video> can appear after mount or be replaced when the open file changes: a
 * MutationObserver follows whichever one is there. This reads an external fact (the element's
 * state) and keeps nothing of its own, hence `useSyncExternalStore` and no effect that sets state.
 * With no video at all (a photo, or a video still being prepared) it reports `paused: false`.
 */
export function usePausedVideo(root: RefObject<HTMLElement | null>): {
  paused: boolean;
  play: () => void;
} {
  const subscribe = useCallback(
    (notify: () => void) => {
      const el = root.current;
      if (!el) return () => {};
      let watched: HTMLVideoElement | null = null;
      const watch = () => {
        const next = firstVideo(root);
        if (next === watched) return;
        for (const type of EVENTS) watched?.removeEventListener(type, notify);
        watched = next;
        for (const type of EVENTS) watched?.addEventListener(type, notify);
        notify();
      };
      watch();
      const observer = new MutationObserver(watch);
      observer.observe(el, { childList: true, subtree: true });
      return () => {
        observer.disconnect();
        for (const type of EVENTS) watched?.removeEventListener(type, notify);
      };
    },
    [root],
  );

  const paused = useSyncExternalStore(
    subscribe,
    () => firstVideo(root)?.paused ?? false,
    () => false,
  );
  const play = useCallback(() => {
    void firstVideo(root)
      ?.play()
      ?.catch(() => undefined);
  }, [root]);
  return { paused, play };
}
