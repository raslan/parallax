import type { FieldDef } from "@/hooks/useQueryBuilder";
import { AUDIO_CODECS } from "@/lib/codecChoices";
import type { AudioFile } from "@/types/audio";
import {
  bitrateField,
  channelsField,
  codecField,
  createdAtSeconds,
  dateField,
  durationField,
  extensionField,
  favoriteField,
  filenameField,
  sampleRateField,
  sizeField,
} from "@/lib/fileFieldFactories";

export const audioFields: FieldDef<AudioFile>[] = [
  extensionField((r) => r.filename),
  sizeField((r) => r.size, {
    defaultValue: 100,
    presets: [
      { label: "10 MB", value: 10 },
      { label: "50 MB", value: 50 },
      { label: "100 MB", value: 100 },
      { label: "500 MB", value: 500 },
    ],
  }),
  durationField((r) => r.duration),
  codecField((r) => r.codec_name, AUDIO_CODECS),
  bitrateField((r) => r.bitrate, 128, [64, 128, 192, 320]),
  channelsField((r) => r.channels),
  sampleRateField((r) => r.sample_rate),
  dateField("date", "Content date", (r) => r.file_date),
  dateField("added", "Added to library", createdAtSeconds),
  dateField("file_modified", "Date modified", (r) => r.file_mtime),
  favoriteField((r) => r.favorite),
  filenameField((r) => r.filename),
];
