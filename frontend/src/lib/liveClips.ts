import type { LiveClip } from "@/types/image";

/** Extra confirmation sentence for the Live Photos among a selection; "" for none. */
export function liveClipNote(count: number): string {
  if (count <= 0) return "";
  return count === 1
    ? "1 of these is a Live Photo; its clip goes with it."
    : `${count} of these are Live Photos; their clips go with them.`;
}

/** How many of `ids` have a clip that goes with them (a shared clip stays put). */
export function countGoingClips(ids: number[], clips: Record<number, LiveClip>): number {
  return ids.filter((id) => clips[id] && !clips[id].shared).length;
}
