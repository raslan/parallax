import { useQuery } from "@tanstack/react-query";
import { observatoryApi, qk } from "@/lib/api";
import type { SubtitleTrack } from "@/types/subtitle";

const NONE: SubtitleTrack[] = [];

/**
 * The subtitles that sit beside a video, in the shape the player takes. Read when the video
 * opens; a failed read just means no captions, never a broken player.
 */
export function useSubtitleTracks(relPath: string, rootId: number): SubtitleTrack[] {
  const { data } = useQuery({
    queryKey: qk.observatory.subtitles(relPath, rootId),
    queryFn: async () => {
      const tracks = await observatoryApi.subtitleTracks(relPath, rootId);
      return tracks.map((t): SubtitleTrack => ({
        lang: t.lang,
        label: t.label,
        hearing_impaired: t.hearingImpaired,
        machine_made: t.machineMade,
        url: t.url,
      }));
    },
    retry: false,
  });
  return data ?? NONE;
}
