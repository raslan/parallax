import type { FieldDef } from "@/hooks/useQueryBuilder";
import { AUDIO_CODECS, VIDEO_CODECS } from "@/lib/codecChoices";
import type { VideoFile } from "@/types/file";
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
  languageField,
  numberField,
  orientationField,
  resolutionField,
  sizeField,
} from "@/lib/fileFieldFactories";

export const videoFields: FieldDef<VideoFile>[] = [
  extensionField((r) => r.filename),
  sizeField((r) => r.size, {
    defaultValue: 500,
    presets: [
      { label: "100 MB", value: 100 },
      { label: "500 MB", value: 500 },
      { label: "1 GB", value: 1000 },
      { label: "2 GB", value: 2000 },
    ],
  }),
  durationField((r) => r.duration),
  resolutionField(
    (r) => r.file_width,
    (r) => r.file_height,
  ),
  orientationField(
    (r) => r.file_width,
    (r) => r.file_height,
  ),
  codecField((r) => r.codec_name, VIDEO_CODECS),
  bitrateField((r) => r.video_bitrate, 5000, [2000, 5000, 10000, 20000]),
  numberField((r) => r.file_fps, {
    key: "fps",
    label: "Framerate",
    defaultOperator: "lt",
    defaultValue: 24,
    unitLabel: "fps",
  }),
  languageField("audio_language", "Audio language", (r) => r.audio_langs),
  codecField((r) => r.audio_codecs, AUDIO_CODECS, { key: "audio_codec", label: "Audio codec" }),
  channelsField((r) => r.channels),
  numberField((r) => r.audio_count, {
    key: "audio_tracks",
    label: "Audio tracks",
    operators: ["gt", "lt", "eq"],
    defaultOperator: "gt",
    defaultValue: 1,
  }),
  languageField("subtitle_language", "Embedded subtitles", (r) => r.sub_langs),
  dateField("date", "Content date", (r) => r.file_date),
  dateField("added", "Added to library", createdAtSeconds),
  dateField("file_modified", "Date modified", (r) => r.file_mtime),
  favoriteField((r) => r.favorite),
  filenameField((r) => r.filename),
];
