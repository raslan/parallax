import { req } from "./client";
import type {
  CompressAudioOptions,
  CompressCodec,
  EncoderFamilies,
  ResolutionPreset,
} from "@/types/compress";
import type { VideoFile } from "@/types/file";

export const compressApi = {
  codecs: () => req<CompressCodec[]>("/compress/codecs"),

  resolutions: () => req<ResolutionPreset[]>("/compress/resolutions"),

  audioOptions: () => req<CompressAudioOptions>("/compress/audio-options"),

  encoderFamilies: () => req<EncoderFamilies>("/compress/encoder-families"),

  libraryFiles: (library_id: number) =>
    req<VideoFile[]>(`/compress/library-files?library_id=${library_id}`),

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
  }) => req<{ job_id: number }>("/compress/start", { method: "POST", body: JSON.stringify(body) }),
};
