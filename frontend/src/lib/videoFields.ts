import type { FieldDef } from "@/hooks/useQueryBuilder";
import {
  dateField,
  durationField,
  filenameField,
  orientationField,
  resolutionField,
  sizeField,
} from "@/lib/fileFieldFactories";
import { parseServerDate } from "@/lib/format";
import type { VideoItem } from "@/lib/videoRows";

/**
 * The filters Video Files offers: the fields a catalogue row carries for a video, which is every
 * field Cleanup filters videos on.
 */
export const videoFields: FieldDef<VideoItem>[] = [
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
      if (row.fps == null) return false;
      const v = value as number;
      return operator === "gt" ? row.fps > v : row.fps < v;
    },
  },
  dateField("date", "Content date", (r) => r.file_date),
  dateField("added", "Added to library", (r) =>
    r.added_at === null ? null : parseServerDate(r.added_at).getTime() / 1000,
  ),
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
    (r) => r.width,
    (r) => r.height,
  ),
  resolutionField(
    (r) => r.width,
    (r) => r.height,
  ),
  filenameField((r) => r.filename),
];
