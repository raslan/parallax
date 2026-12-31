import type { AudioChannelOp } from "@/lib/api/audioToolbox";

export type VideoFixKey =
  | "trim"
  | "audio"
  | "rotate"
  | "normalize"
  | "repair"
  | "faststart"
  | "sync";

export type VideoFixValues = {
  trimStart: number;
  trimEnd: number;
  audioChannel: "auto" | "left" | "right";
  rotateDeg: 90 | 180 | 270;
  syncOffsetMs: number;
};

export const VIDEO_FIX_LABELS: Record<VideoFixKey, string> = {
  trim: "Trim",
  audio: "Audio channel",
  rotate: "Rotate",
  normalize: "Normalize volume",
  repair: "Repair audio",
  faststart: "Faststart",
  sync: "A/V sync offset",
};

export const VIDEO_FIX_ORDER: VideoFixKey[] = [
  "trim",
  "audio",
  "rotate",
  "normalize",
  "repair",
  "faststart",
  "sync",
];

export const VIDEO_FIX_DEFAULTS: VideoFixValues = {
  trimStart: 0,
  trimEnd: 0,
  audioChannel: "auto",
  rotateDeg: 90,
  syncOffsetMs: 0,
};

export type AudioFixKey = "trim" | "channel" | "normalize" | "repair" | "m4a";

export type AudioFixValues = {
  trimStart: number;
  trimEnd: number;
  channelOp: AudioChannelOp;
};

export const AUDIO_FIX_LABELS: Record<AudioFixKey, string> = {
  trim: "Trim",
  channel: "Channel fix",
  normalize: "Normalize loudness",
  repair: "Repair audio",
  m4a: "Repackage to M4A",
};

export const AUDIO_FIX_ORDER: AudioFixKey[] = ["trim", "channel", "normalize", "repair", "m4a"];

export const AUDIO_FIX_DEFAULTS: AudioFixValues = {
  trimStart: 0,
  trimEnd: 0,
  channelOp: "mono",
};

export const CHANNEL_OPTIONS: { value: AudioChannelOp; label: string }[] = [
  { value: "mono", label: "Force mono" },
  { value: "downmix_stereo", label: "Downmix to stereo" },
  { value: "left_to_both", label: "Left channel to both" },
  { value: "right_to_both", label: "Right channel to both" },
];

/** The fixes in use, for the button that opens them. */
export function fixesLine<K extends string>(inUse: K[], labels: Record<K, string>): string {
  return inUse.map((k) => labels[k]).join(", ") || "none yet";
}
