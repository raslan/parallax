import type { FieldDef } from "@/hooks/useQueryBuilder";
import type { VideoFile } from "@/types/file";
import {
  codecField,
  createdAtSeconds,
  dateField,
  durationField,
  favoriteField,
  filenameField,
  orientationField,
  resolutionField,
  sizeField,
} from "@/lib/fileFieldFactories";

const VIDEO_CODECS = [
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

export const videoFields: FieldDef<VideoFile>[] = [
  durationField((r) => r.duration),
  {
    key: "fps",
    label: "Framerate",
    category: "numeric",
    valueType: "number",
    operators: ["gt", "lt"],
    defaultOperator: "lt",
    defaultValue: 24,
    unitLabel: "fps",
    test: (row, operator, value) => {
      if (row.file_fps == null) return false;
      const v = value as number;
      return operator === "gt" ? row.file_fps > v : row.file_fps < v;
    },
  },
  dateField("date", "Content date", (r) => r.file_date),
  dateField("added", "Added to library", createdAtSeconds),
  dateField("file_modified", "Date modified", (r) => r.file_mtime),
  sizeField((r) => r.size, {
    defaultValue: 500,
    presets: [
      { label: "100 MB", value: 100 },
      { label: "500 MB", value: 500 },
      { label: "1 GB", value: 1000 },
      { label: "2 GB", value: 2000 },
    ],
  }),
  orientationField(
    (r) => r.file_width,
    (r) => r.file_height,
  ),
  resolutionField(
    (r) => r.file_width,
    (r) => r.file_height,
  ),
  codecField((r) => r.codec_name, VIDEO_CODECS),
  filenameField((r) => r.filename, { nfc: true }),
  favoriteField((r) => r.favorite),
];
