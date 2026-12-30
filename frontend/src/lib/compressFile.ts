import { estimateAudioBytes, type AudioPick } from "@/lib/compressAudio";
import { estimateVideoSize } from "@/lib/compressEstimate";
import type { CompressAudioOptions, CompressCodec, EncoderFamilies } from "@/types/compress";
import type { VideoFile } from "@/types/file";

export type EncodeSettings = {
  codec: string;
  crf: number;
  speed: string;
  maxShortSide: number | null;
  audio: AudioPick;
  audioOptions: CompressAudioOptions | undefined;
  /** The encoder family per output codec; undefined until loaded. */
  families: EncoderFamilies | undefined;
  /** The files whose audio tracks become one; empty unless the option is ticked. */
  combineIds: ReadonlySet<number>;
};

// Added here, not by the server: Splice reads the same codec list and cannot copy.
export const COPY_VIDEO: CompressCodec = {
  id: "copy",
  label: "Copy video",
  encoder: "",
  default_crf: 23,
  crf_min: 0,
  crf_max: 51,
  description:
    "Leaves the picture exactly as it is, so only the audio settings apply. .webm, .flv, .avi and .wmv files still become .mkv.",
};

// Resolution-name convention: the number names the SHORT side in landscape
// orientation (1080p = height 1080, the short side; 4K = height 2160, the
// short side) — applied to whichever side is actually shorter so portrait
// sources are capped correctly too. Follows backend `_scale_filter` in compressor.py.
export function exceedsMaxResolution(f: VideoFile, maxShortSide: number | null): boolean {
  if (!maxShortSide || !f.file_width || !f.file_height) return false;
  return Math.min(f.file_width, f.file_height) > maxShortSide;
}

// The video part of a file is estimated from its bitrate density and the active encoder
// (`estimateVideoSize`); its audio is taken out first and added back at what the audio pick makes
// of it (`estimateAudioBytes`). `rough` means the flat per-codec table was used instead.
export function estimateFile(f: VideoFile, enc: EncodeSettings): { bytes: number; rough: boolean } {
  const audio = estimateAudioBytes(
    f.audio_tracks,
    f.duration,
    enc.audio,
    enc.audioOptions,
    enc.combineIds.has(f.id),
  );
  if (enc.codec === COPY_VIDEO.id) {
    return { bytes: f.size - audio.before + audio.after, rough: false };
  }
  return estimateVideoSize(
    {
      size: f.size,
      codecName: f.codec_name,
      videoBitrate: f.video_bitrate,
      width: f.file_width,
      height: f.file_height,
      fps: f.file_fps,
      duration: f.duration,
      targetCodec: enc.codec,
      crf: enc.crf,
      speed: enc.speed,
      maxShortSide: enc.maxShortSide,
      audioBefore: audio.before,
      audioAfter: audio.after,
    },
    enc.families,
  );
}

/** What a set of files comes to now and after: `rough` counts the guesses among them. */
export interface Totals {
  count: number;
  size: number;
  estimated: number;
  rough: number;
}

export function totalsOf(files: VideoFile[], enc: EncodeSettings): Totals {
  const totals: Totals = { count: files.length, size: 0, estimated: 0, rough: 0 };
  for (const f of files) {
    const est = estimateFile(f, enc);
    totals.size += f.size;
    totals.estimated += est.bytes;
    if (est.rough) totals.rough += 1;
  }
  return totals;
}

export function savingsPct(size: number, estimated: number): number {
  return size > 0 ? Math.round((1 - estimated / size) * 100) : 0;
}
