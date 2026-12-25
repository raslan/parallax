import type { FieldDef } from "@/hooks/useQueryBuilder";
import type { AudioFile } from "@/types/audio";
import {
  codecField,
  createdAtSeconds,
  dateField,
  durationField,
  favoriteField,
  filenameField,
  sizeField,
} from "@/lib/fileFieldFactories";

const AUDIO_CODECS = [
  { label: "MP3", value: "mp3", ids: ["mp3"] },
  { label: "AAC", value: "aac", ids: ["aac"] },
  { label: "Opus", value: "opus", ids: ["opus"] },
  { label: "Vorbis", value: "vorbis", ids: ["vorbis"] },
  { label: "FLAC", value: "flac", ids: ["flac"] },
  { label: "ALAC", value: "alac", ids: ["alac"] },
  { label: "PCM (WAV, AIFF)", value: "pcm", ids: ["pcm_"] },
  { label: "WMA", value: "wma", ids: ["wma"] },
  { label: "Other", value: "other", ids: [] },
];

export const audioFields: FieldDef<AudioFile>[] = [
  durationField((r) => r.duration),
  dateField("date", "Content date", (r) => r.file_date),
  dateField("added", "Added to library", createdAtSeconds),
  dateField("file_modified", "Date modified", (r) => r.file_mtime),
  sizeField((r) => r.size, {
    defaultValue: 100,
    presets: [
      { label: "10 MB", value: 10 },
      { label: "50 MB", value: 50 },
      { label: "100 MB", value: 100 },
      { label: "500 MB", value: 500 },
    ],
  }),
  codecField((r) => r.codec_name, AUDIO_CODECS),
  filenameField((r) => r.filename, { nfc: true }),
  favoriteField((r) => r.favorite),
];
