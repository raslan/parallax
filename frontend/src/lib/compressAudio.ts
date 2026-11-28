import type { AudioTrack } from "@/types/file";
import type { CompressAudioOptions } from "@/types/compress";

// The audio half of the Compress size estimate. Mirrors `audio_target_kbps`, `_audio_choice` and
// `estimate_audio_bytes` in the backend's `compressor.py` — keep the arithmetic identical.

/** Source codecs that carry no bitrate worth matching (re-encoding them is never an up-conversion). */
const LOSSLESS = new Set(["flac", "alac", "truehd", "mlp", "wavpack", "tta"]);

export type AudioPick = { mode: string; quality: string; stereo: boolean };

/** What the page sends: the user's pick, or the defaults before the options load. */
export const DEFAULT_AUDIO_PICK: AudioPick = { mode: "auto", quality: "medium", stereo: false };

/** AAC bitrate for a track: the quality's stereo rate, doubled for surround. */
export function audioTargetKbps(
  qualities: CompressAudioOptions["qualities"],
  quality: string,
  channels: number | null | undefined,
): number {
  const base = qualities.find((q) => q.id === quality)?.kbps ?? 192;
  return channels && channels > 2 ? base * 2 : base;
}

/** The AAC rate a track is converted at, or null when it is copied. `force` is a changed
 *  container, which converts every track. */
export function audioChoice(
  track: AudioTrack,
  pick: AudioPick,
  opts: CompressAudioOptions,
  force = false,
): number | null {
  const mode = force ? "reencode" : pick.mode;
  const codec = (track.codec ?? "").toLowerCase();
  if (mode === "copy") return null;
  if (mode === "auto" && opts.web_safe_codecs.includes(codec)) return null;
  const srcCh = track.channels;
  const outCh = pick.stereo && srcCh && srcCh > 2 ? 2 : srcCh;
  let target = audioTargetKbps(opts.qualities, pick.quality, outCh);
  const srcKbps = track.bitrate ? Math.round(track.bitrate / 1000) : null;
  if (mode === "reencode" && !force) {
    // Already AAC at or under the target: a re-encode could only lower its quality.
    if (codec === "aac" && srcKbps && srcKbps <= target * 1.15 && outCh === srcCh) return null;
  }
  if (srcKbps && !LOSSLESS.has(codec)) target = Math.min(target, srcKbps);
  return target;
}

/** Bytes the file's audio takes now, and after the pick. A track with no known bitrate counts as
 *  zero in both (it stays part of the rest of the file). */
export function estimateAudioBytes(
  tracks: AudioTrack[] | null | undefined,
  durationS: number | null | undefined,
  pick: AudioPick,
  opts: CompressAudioOptions | undefined,
): { before: number; after: number } {
  if (!tracks || !durationS || durationS <= 0 || !opts) return { before: 0, after: 0 };
  let before = 0;
  let after = 0;
  for (const t of tracks) {
    if (!t.bitrate) continue;
    const kept = (t.bitrate * durationS) / 8;
    before += kept;
    const kbps = audioChoice(t, pick, opts);
    after += kbps === null ? kept : (kbps * 1000 * durationS) / 8;
  }
  return { before: Math.floor(before), after: Math.floor(after) };
}
