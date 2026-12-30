import type { CompressSettingsState } from "@/hooks/useCompressSettings";
import type { AudioPick } from "@/lib/compressAudio";

export const AUDIO_MODE_OPTIONS = [
  {
    id: "auto",
    label: "Auto",
    hint: "Copies every track a browser can play and converts only the rest (AC3, DTS, TrueHD and similar) to AAC. Nothing else changes.",
  },
  {
    id: "copy",
    label: "Copy",
    hint: "Leaves every audio track as it is, unless it is combined or repaired below.",
  },
  {
    id: "reencode",
    label: "Re-encode",
    hint: "Converts every track to AAC at the quality below. A track already AAC at or under that quality is copied, so audio is never made worse for nothing.",
  },
];

export function audioLine(audio: AudioPick): string {
  return [
    AUDIO_MODE_OPTIONS.find((m) => m.id === audio.mode)?.label,
    audio.combine && "combine tracks",
    audio.repair && "repair audio",
  ]
    .filter(Boolean)
    .join(", ");
}

/** Compress's settings at a glance, for the button that opens them: "HEVC, CRF 28, medium". */
export function compressSettingsLine(s: CompressSettingsState): string {
  const codec = s.codecs.find((c) => c.id === s.codec)?.label ?? s.codec.toUpperCase();
  const cap = s.resolutions.find((r) => r.id === s.maxResolution);
  const picture = s.copying
    ? []
    : [`CRF ${s.crf}`, s.showSpeed && s.speed, cap && cap.id !== "original" && `max ${cap.label}`];
  return [codec, ...picture, `audio ${audioLine(s.audio)}`].filter(Boolean).join(", ");
}
