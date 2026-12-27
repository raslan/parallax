import { req } from "./client";
import type {
  CombinePreview,
  CompressAudioOptions,
  CompressCodec,
  EncoderFamilies,
  ResolutionPreset,
} from "@/types/compress";

export const compressApi = {
  codecs: () => req<CompressCodec[]>("/compress/codecs"),

  resolutions: () => req<ResolutionPreset[]>("/compress/resolutions"),

  audioOptions: () => req<CompressAudioOptions>("/compress/audio-options"),

  encoderFamilies: () => req<EncoderFamilies>("/compress/encoder-families"),

  combinePreview: (file_ids: number[]) =>
    req<CombinePreview>("/compress/combine-preview", {
      method: "POST",
      body: JSON.stringify({ file_ids }),
    }),

  start: (body: {
    file_ids: number[];
    codec: string;
    crf: number;
    speed: string;
    keep_original: boolean;
    max_resolution: string | null;
    audio_mode: string;
    audio_quality: string;
    audio_stereo: boolean;
    combine_audio: boolean;
    repair_audio: boolean;
  }) => req<{ job_id: number }>("/compress/start", { method: "POST", body: JSON.stringify(body) }),
};
