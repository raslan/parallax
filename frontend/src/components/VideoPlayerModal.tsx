import { lazy, Suspense, useEffect, useId, useRef, useState } from "react";
import { useModalFocus } from "@/hooks/useModalFocus";
import { useVideoZoom } from "@/hooks/useVideoZoom";
import { usePlayerKeys } from "@/hooks/usePlayerKeys";
import { seekWithArrows } from "@/lib/arrowSeek";
import { Loader2, X } from "lucide-react";
import { streamApi } from "@/lib/api";
import { notifyUnauthorized } from "@/lib/api/client";
import { useVideoSource } from "@/hooks/useVideoSource";
import type { StreamPrepareStatus } from "@/types/stream";
import type { SubtitleTrack } from "@/types/subtitle";
import { formatSize, formatDuration, formatBitrate } from "@/lib/format";
import { ProgressBar } from "@/components/ProgressBar";
import { TapHint } from "@/components/TapHint";
import { FileDetailsButton, WithFileDetails } from "@/components/FileDetails";
import { cn } from "@/lib/utils";
import type { CatalogueKind } from "@/types/catalogue";

// Video.js and its skin CSS load on first open so they stay out of the main bundle.
const VideoJsPlayer = lazy(() => import("./VideoJsPlayer"));
const VideoJsAudioPlayer = lazy(() => import("./VideoJsAudioPlayer"));

const noop = () => {};

const panelWidth = (audio: boolean | undefined, details: boolean) =>
  audio ? (details ? "max-w-4xl" : "max-w-lg") : details ? "max-w-7xl" : "max-w-5xl";

/** The usual height cap, and on an upright phone room for the details below the picture. */
const OVER_DETAILS =
  "[&_video]:max-h-[calc(100dvh-8rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] max-md:portrait:[&_video]:max-h-[38dvh]";

interface PlayableFile {
  id: number;
  filename: string;
  path: string;
  size?: number;
  duration?: number | null;
  codec_name?: string | null;
  video_bitrate?: number | null;
  /** Audio files state one bitrate, under this name. */
  bitrate?: number | null;
}

/** What the player already knows about the file, on one line under the picture. */
function FileFacts({ file }: { file: PlayableFile }) {
  const bitrate = file.video_bitrate ?? file.bitrate;
  return (
    <p className="text-white/50 text-xs text-center shrink-0 wrap-anywhere">
      {file.size ? formatSize(file.size) : ""}
      {file.duration ? ` · ${formatDuration(file.duration)}` : ""}
      {file.codec_name ? ` · ${file.codec_name.toUpperCase()}` : ""}
      {bitrate ? ` · ${formatBitrate(bitrate)}` : ""}
      {" · "}
      {file.path}
    </p>
  );
}

export function VideoPlayerModal({
  file,
  streamUrl,
  subtitleTracksUrl,
  isAudio,
  catalogue,
  prepareFn = streamApi.prepare,
  statusFn = streamApi.status,
  onClose,
}: {
  file: PlayableFile;
  streamUrl: string;
  subtitleTracksUrl?: string;
  isAudio?: boolean;
  /** Which catalogue `file.id` belongs to; left out for a file that is in none. */
  catalogue?: CatalogueKind;
  prepareFn?: (path: string) => Promise<StreamPrepareStatus>;
  /** Poll the prep started by `prepareFn`; pass both or neither. */
  statusFn?: (path: string) => Promise<StreamPrepareStatus>;
  onClose: () => void;
}) {
  const [tracks, setTracks] = useState<SubtitleTrack[]>([]);
  const [tracksReady, setTracksReady] = useState(false);
  const [showDetails, setShowDetails] = useState(false);

  // Some source files carry an audio codec (AC3/DTS/TrueHD 5.1 etc.) the
  // browser can't decode natively — video plays, audio is silent. The backend
  // converts those to a live HLS stream (video copied, audio to AAC) that is
  // playable within seconds; this checks/starts it before the player opens.
  // Audio files never get a converted stream; they play as-is (`skip`).
  const {
    status: prepStatus,
    hlsUrl,
    progress: prepProgress,
    error: prepError,
  } = useVideoSource({
    path: file.path,
    streamUrl,
    prepareFn,
    statusFn,
    skip: !!isAudio,
  });

  const stage = useRef<HTMLDivElement>(null);
  useVideoZoom(
    stage,
    (prepStatus === "ready" || prepStatus === "error") && tracksReady,
    true,
    noop,
  );

  const dialog = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useModalFocus(dialog, { onEscape: onClose });
  usePlayerKeys(dialog);
  // The arrows seek 5 s, as in Observatory's viewer; captured so Video.js never also seeks.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => void seekWithArrows(e, "[data-media-player]");
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, []);

  // Fetch subtitle tracks before mounting the player so its <track> children
  // are in the DOM from the first render.
  useEffect(() => {
    if (prepStatus !== "ready" && prepStatus !== "error") return;
    if (!subtitleTracksUrl) {
      // Mark tracks ready when no URL available
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setTracksReady(true);
      return;
    }
    fetch(subtitleTracksUrl)
      .then((r) => {
        if (r.status === 401) notifyUnauthorized();
        return r.ok ? r.json() : [];
      })
      .then((t: SubtitleTrack[]) => {
        setTracks(t);
        setTracksReady(true);
      })
      .catch(() => setTracksReady(true));
  }, [subtitleTracksUrl, prepStatus]);

  return (
    <div
      ref={dialog}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      tabIndex={-1}
      className="fixed inset-0 z-50 flex flex-col items-center justify-center outline-hidden"
    >
      {/* A click here is the mouse's Escape, so it is hidden from assistive tech. */}
      <div aria-hidden className="fixed inset-0 bg-black/85" onClick={onClose} />
      <div
        className={cn(
          "relative z-10 w-full px-safe-4 flex flex-col gap-3 max-h-dvh pt-safe-4 pb-safe-4",
          panelWidth(isAudio, showDetails),
        )}
      >
        <div className="flex items-center justify-between shrink-0">
          <TapHint content={file.path}>
            <p
              id={titleId}
              className="min-w-0 text-white text-sm font-medium truncate pr-4"
              title={file.path}
            >
              {file.filename}
            </p>
          </TapHint>
          <div className="flex shrink-0 items-center gap-3">
            {catalogue && (
              <FileDetailsButton open={showDetails} onToggle={() => setShowDetails(!showDetails)} />
            )}
            <button
              onClick={onClose}
              aria-label="Close player"
              className="touch-target text-white/70 hover:text-white transition-colors shrink-0"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>
        <WithFileDetails file={catalogue && showDetails ? { kind: catalogue, id: file.id } : null}>
          <div ref={stage} data-media-player className="min-h-0 min-w-0 flex-1">
            {(prepStatus === "checking" || prepStatus === "running") && (
              <div className="flex flex-col items-center justify-center gap-3 py-24 text-center">
                <Loader2 className="h-6 w-6 animate-spin text-white/70" />
                <p className="text-white/80 text-sm max-w-sm">
                  This file's audio isn't supported by your browser — converting it for playback…
                </p>
                {prepStatus === "running" && (
                  <ProgressBar
                    value={Math.max(2, prepProgress)}
                    label="Converting audio for playback"
                    className="w-48 h-1 bg-white/15"
                    barClassName="bg-white/70"
                  />
                )}
              </div>
            )}
            {prepStatus === "error" && (
              <TapHint content={prepError}>
                <p
                  className="text-white/60 text-xs text-center py-4"
                  title={prepError ?? undefined}
                >
                  Couldn't convert this file's audio — playing original (audio may be silent).
                </p>
              </TapHint>
            )}
            {(prepStatus === "ready" || prepStatus === "error") && tracksReady && (
              <Suspense
                fallback={
                  <div className="flex justify-center py-24">
                    <Loader2 className="h-6 w-6 animate-spin text-white/70" />
                  </div>
                }
              >
                {isAudio ? (
                  <VideoJsAudioPlayer key={file.id} streamUrl={streamUrl} />
                ) : (
                  <VideoJsPlayer
                    key={file.id}
                    streamUrl={streamUrl}
                    hlsUrl={hlsUrl}
                    tracks={tracks}
                    videoClassName={showDetails ? OVER_DETAILS : undefined}
                  />
                )}
              </Suspense>
            )}
          </div>
        </WithFileDetails>
        <FileFacts file={file} />
      </div>
    </div>
  );
}
