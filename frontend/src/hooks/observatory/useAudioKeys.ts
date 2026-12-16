import { useEffect } from "react";
import { SEEK_TAIL } from "@/lib/audio/engine";
import { audioBoundary } from "@/lib/audio/boundary";
import type { AudioPlayer, AudioProgress } from "./useAudioPlayer";
import { KEY_SEEK_S } from "@/lib/arrowSeek";

/** Seconds an arrow seeks; the video viewer uses the same step. */
/** Seconds from the start that count as being at it. */
const EDGE_S = 0.5;
/** At the end, the engine parks a seek this far short, so the window must include it. */
const END_EDGE_S = Math.max(EDGE_S, SEEK_TAIL);

/** Controls and sliders keep their own arrow keys. */
const OWN_KEYS =
  "input, select, textarea, button, a[href], [role='slider'], [role^='menu'], [contenteditable='true']";

/**
 * Arrows drive the loaded recording wherever focus is on the Audio page: ±5 s, and at an
 * edge the boundary rule (pause, then the previous or next recording). The waveform's own
 * handler keeps the keys while the slider is focused; the viewer's player, if one is open,
 * keeps them too.
 */
export function useAudioKeys(player: AudioPlayer, progress: AudioProgress) {
  const current = player.current;
  const playing = player.playing;
  const { position, duration } = progress;
  const { skip, next, prev, toggle } = player;

  useEffect(() => {
    if (current === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      const target = e.target;
      if (target instanceof HTMLElement && target.closest(OWN_KEYS)) return;
      // A video viewer owns its arrows while it is open.
      if (document.querySelector("[data-ob-player]")) return;
      const step = e.key === "ArrowRight" ? 1 : -1;
      e.preventDefault();
      const atEdge =
        duration > 0 && (step === 1 ? position >= duration - END_EDGE_S : position <= EDGE_S);
      if (!atEdge) {
        skip(step * KEY_SEEK_S);
        return;
      }
      // A held key must not walk the queue.
      if (e.repeat) return;
      audioBoundary(
        { playing, onToggle: toggle, onPrev: prev, onNext: next, onSeekFraction: () => {} },
        step === 1 ? "next" : "prev",
        true,
      );
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [current, playing, position, duration, skip, next, prev, toggle]);
}
