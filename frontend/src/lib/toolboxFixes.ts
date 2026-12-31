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

/** The fixes in use, for the button that opens them. */
export function fixesLine<K extends string>(inUse: K[], labels: Record<K, string>): string {
  return inUse.map((k) => labels[k]).join(", ") || "none yet";
}
