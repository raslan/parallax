import { useCallback, useRef } from "react";

/**
 * A ref callback for a player's wrapper that stops and releases its media elements once the wrapper
 * really leaves the page.
 *
 * A removed `<video>` or `<audio>` keeps playing while the browser still references it (an HLS
 * engine does), so skipping between rows layered one file's sound on the last one's. React's
 * development StrictMode detaches and re-attaches the ref on the same, still mounted element;
 * releasing it then would strip a `src` React never sets again and leave the spinner up for good,
 * so the release waits a microtask and only happens if the wrapper really is gone.
 */
export function useReleaseMediaRef(onAttach?: (el: HTMLElement) => void) {
  const wrapper = useRef<HTMLElement | null>(null);
  return useCallback(
    (el: HTMLElement | null) => {
      if (el) {
        wrapper.current = el;
        onAttach?.(el);
        return;
      }
      const gone = wrapper.current;
      wrapper.current = null;
      queueMicrotask(() => {
        if (!gone || wrapper.current === gone || gone.isConnected) return;
        gone.querySelectorAll<HTMLMediaElement>("video, audio").forEach((m) => {
          m.pause();
          m.removeAttribute("src");
          m.load();
        });
      });
    },
    [onAttach],
  );
}
