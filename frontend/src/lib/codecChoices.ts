/** The choices of the codec and format filters. `ids` are lower-case prefixes of the stored value. */
export interface CodecChoice {
  label: string;
  value: string;
  /** Empty for the choice that takes every value the others do not. */
  ids: string[];
}

export const VIDEO_CODECS: CodecChoice[] = [
  { label: "H.264", value: "h264", ids: ["h264"] },
  { label: "HEVC (H.265)", value: "hevc", ids: ["hevc", "h265"] },
  { label: "AV1", value: "av1", ids: ["av1"] },
  { label: "VP9", value: "vp9", ids: ["vp9"] },
  { label: "VP8", value: "vp8", ids: ["vp8"] },
  { label: "MPEG-4 (DivX, Xvid)", value: "mpeg4", ids: ["mpeg4", "msmpeg4"] },
  { label: "MPEG-1/2", value: "mpeg2", ids: ["mpeg1", "mpeg2"] },
  { label: "WMV (VC-1)", value: "wmv", ids: ["wmv", "vc1"] },
  { label: "ProRes", value: "prores", ids: ["prores"] },
  { label: "Other", value: "other", ids: [] },
];

export const AUDIO_CODECS: CodecChoice[] = [
  { label: "AAC", value: "aac", ids: ["aac"] },
  { label: "MP3", value: "mp3", ids: ["mp3"] },
  { label: "Opus", value: "opus", ids: ["opus"] },
  { label: "Vorbis", value: "vorbis", ids: ["vorbis"] },
  { label: "FLAC", value: "flac", ids: ["flac"] },
  { label: "ALAC", value: "alac", ids: ["alac"] },
  { label: "PCM (WAV, AIFF)", value: "pcm", ids: ["pcm_"] },
  { label: "WMA", value: "wma", ids: ["wma"] },
  { label: "AC-3 (Dolby Digital)", value: "ac3", ids: ["ac3"] },
  { label: "E-AC-3 (Dolby Digital Plus)", value: "eac3", ids: ["eac3"] },
  { label: "TrueHD", value: "truehd", ids: ["truehd"] },
  { label: "DTS", value: "dts", ids: ["dts"] },
  { label: "Other", value: "other", ids: [] },
];

export const IMAGE_FORMATS: CodecChoice[] = [
  { label: "JPEG", value: "jpeg", ids: ["jpg", "jpeg", "mpo"] },
  { label: "PNG", value: "png", ids: ["png"] },
  { label: "WebP", value: "webp", ids: ["webp"] },
  { label: "GIF", value: "gif", ids: ["gif"] },
  { label: "HEIC", value: "heic", ids: ["heic", "heif"] },
  { label: "AVIF", value: "avif", ids: ["avif"] },
];
