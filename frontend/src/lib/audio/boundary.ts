import type { PlayerView } from "@/types/audioPlayer";

/**
 * What an arrow that reached the boundary does: take the playhead to the edge and pause if it
 * is playing, or, already parked there and paused, move to the previous or next recording.
 */
export function audioBoundary(
  view: Pick<PlayerView, "playing" | "onToggle" | "onPrev" | "onNext" | "onSeekFraction">,
  direction: "prev" | "next",
  already: boolean,
) {
  if (!already) view.onSeekFraction(direction === "next" ? 1 : 0);
  if (view.playing) view.onToggle();
  else if (already) {
    if (direction === "next") view.onNext();
    else view.onPrev();
  }
}
