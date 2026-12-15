import { req } from "./client";
import type { AudioAboveTarget, AudioCodec } from "@/types/audio";

export const audioCompressApi = {
  codecs: () => req<AudioCodec[]>("/audio-compress/codecs"),

  aboveTarget: (library_id: number, codec: string, bitrate: number) =>
    req<AudioAboveTarget>(
      `/audio-compress/above-target?library_id=${library_id}&codec=${codec}&bitrate=${bitrate}`,
    ),

  start: (body: {
    file_ids: number[];
    codec: string;
    bitrate: number;
    keep_original: boolean;
    m4a: boolean;
  }) =>
    req<{ job_id: number }>("/audio-compress/start", {
      method: "POST",
      body: JSON.stringify(body),
    }),
};
