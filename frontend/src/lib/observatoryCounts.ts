import type { ObsFolder } from "@/types/observatory";

export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * What a folder directly holds, as short phrases (`["2 folders", "3 photos"]`), zeros left out.
 * One writer for every card, hero and row, so the order and the singular are the same everywhere.
 * `media: false` leaves photos and videos out (the Audio page); `audio` names the recordings
 * ("recording" by default, "file" on Audio, null to leave them out).
 */
export function countParts(
  counts: ObsFolder["counts"],
  {
    media = true,
    audio = "recording",
  }: { media?: boolean; audio?: "recording" | "file" | null } = {},
): string[] {
  return [
    counts.folders ? plural(counts.folders, "folder", "folders") : null,
    media && counts.image ? plural(counts.image, "photo", "photos") : null,
    media && counts.video ? plural(counts.video, "video", "videos") : null,
    audio && counts.audio ? plural(counts.audio, audio, `${audio}s`) : null,
  ].filter((p): p is string => p !== null);
}
