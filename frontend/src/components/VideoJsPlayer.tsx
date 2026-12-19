// The Video.js 10 video player behind VideoPlayerModal. Loaded lazily (React.lazy) so the player
// code and its skin CSS stay out of the main bundle until something is first played.
import "@videojs/react/video/neutral-skin.css";
import { NeutralVideoSkin, Video, VideoPlayer } from "@videojs/react/video";
import { HlsVideo } from "@videojs/react/media/hls-video";
import type { SubtitleTrack } from "@/types/subtitle";
import { useReleaseMediaRef } from "@/hooks/useReleaseMediaRef";
import { MEDIA_THEME_STYLE, focusPlayer } from "./videoJsShared";
import { VolumePersistence } from "./VolumePersistence";
import { PlayOnLoad } from "./PlayOnLoad";
import { cn } from "@/lib/utils";
import { PlayerSeek, type SeekRequest } from "./PlayerSeek";
import { PlayerTime } from "./PlayerTime";
import { PlayerControls, type TapControls } from "./PlayerControls";
import { TapToPlay } from "./TapToPlay";

/** Index of the track to show on load: the browser's language if a track matches, else the first. */
function defaultTrackIndex(tracks: SubtitleTrack[]): number {
  const lang = navigator.language.toLowerCase().split("-")[0];
  const match = tracks.findIndex((t) => t.lang.toLowerCase().split("-")[0] === lang);
  return match >= 0 ? match : 0;
}

export default function VideoJsPlayer({
  streamUrl,
  hlsUrl,
  tracks,
  extraTracks,
  seekRequest,
  onTime,
  compact,
  videoClassName,
  tapControls,
}: {
  streamUrl: string;
  /** Live HLS playlist for files whose audio the browser can't decode; replaces `streamUrl`. */
  hlsUrl?: string | null;
  tracks: SubtitleTrack[];
  /** Temporary tracks (e.g. a candidate preview) listed after `tracks`; when present the first
   * one is shown. */
  extraTracks?: SubtitleTrack[];
  /** Seek to `time` whenever `nonce` changes. */
  seekRequest?: SeekRequest;
  onTime?: (seconds: number) => void;
  /** For a small panel: the video is capped at a third of the screen instead of nearly all of it. */
  compact?: boolean;
  /** Replaces the default height cap on the video (a Tailwind `[&_video]:max-h-*` class). */
  videoClassName?: string;
  /** Opt in to follow and set the controls' visibility from outside (Observatory's touch viewer). */
  tapControls?: TapControls;
}) {
  const all = extraTracks?.length ? [...tracks, ...extraTracks] : tracks;
  const shown = extraTracks?.length ? tracks.length : defaultTrackIndex(tracks);
  const trackEls = all.map((t, i) => (
    <track
      key={t.url}
      kind="subtitles"
      label={t.label}
      srcLang={t.lang}
      src={t.url}
      default={i === shown}
    />
  ));
  const attach = useReleaseMediaRef(focusPlayer);
  return (
    <div ref={attach}>
      <VideoPlayer>
        {/* The skin's <video> is width/height 100% of an auto-height box, so a tall video gets a
            box taller than the screen. Cap the video itself (not the skin, which would clip it)
            and object-fit: contain letterboxes it inside. */}
        <NeutralVideoSkin
          className={cn(
            "bg-black [&_.video-controls-backdrop]:hidden",
            compact
              ? "[&_video]:max-h-[35dvh]"
              : (videoClassName ??
                  "[&_video]:max-h-[calc(100dvh-8rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))]"),
          )}
          style={MEDIA_THEME_STYLE}
        >
          <VolumePersistence />
          <PlayOnLoad />
          <TapToPlay />
          <PlayerSeek request={seekRequest} />
          {onTime && <PlayerTime onTime={onTime} />}
          {tapControls && <PlayerControls {...tapControls} />}
          {hlsUrl ? (
            <HlsVideo src={hlsUrl} playsInline>
              {trackEls}
            </HlsVideo>
          ) : (
            <Video src={streamUrl} playsInline>
              {trackEls}
            </Video>
          )}
        </NeutralVideoSkin>
      </VideoPlayer>
    </div>
  );
}
