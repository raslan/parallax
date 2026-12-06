import type { FieldDef } from "@/hooks/useQueryBuilder";
import type { ImageFile } from "@/types/image";
import { createdAtSeconds, dateField, filenameField } from "@/lib/fileFieldFactories";

const LABEL_GROUPS: { label: string; labels: string[] }[] = [
  {
    label: "Exposed",
    labels: [
      "FEMALE_BREAST_EXPOSED",
      "FEMALE_GENITALIA_EXPOSED",
      "MALE_GENITALIA_EXPOSED",
      "MALE_BREAST_EXPOSED",
      "BUTTOCKS_EXPOSED",
      "ANUS_EXPOSED",
    ],
  },
  {
    label: "Covered",
    labels: [
      "FEMALE_BREAST_COVERED",
      "FEMALE_GENITALIA_COVERED",
      "MALE_GENITALIA_COVERED",
      "BUTTOCKS_COVERED",
      "ANUS_COVERED",
    ],
  },
  {
    label: "Other",
    labels: [
      "BELLY_EXPOSED",
      "BELLY_COVERED",
      "ARMPITS_EXPOSED",
      "ARMPITS_COVERED",
      "FEET_EXPOSED",
      "FEET_COVERED",
      "FACE_FEMALE",
      "FACE_MALE",
    ],
  },
];

function labelField(label: string, group: string): FieldDef<ImageFile> {
  return {
    key: `label:${label}`,
    label,
    category: "label",
    group,
    valueType: "percent",
    operators: ["gte", "lt"],
    defaultOperator: "gte",
    defaultValue: 70,
    test: (row, operator, value) => {
      const threshold = (value as number) / 100;
      const match = row.detections.find((d) => d.label === label);
      const confidence = match?.confidence ?? 0;
      return operator === "gte" ? confidence >= threshold : confidence < threshold;
    },
  };
}

const generalFields: FieldDef<ImageFile>[] = [
  {
    key: "size",
    label: "File size",
    category: "numeric",
    valueType: "number",
    operators: ["gt", "lt"],
    defaultOperator: "gt",
    defaultValue: 5,
    unitLabel: "MB",
    presets: [
      { label: "1 MB", value: 1 },
      { label: "5 MB", value: 5 },
      { label: "20 MB", value: 20 },
      { label: "50 MB", value: 50 },
    ],
    test: (row, operator, value) => {
      const mb = row.size / (1024 * 1024);
      const v = value as number;
      return operator === "gt" ? mb > v : mb < v;
    },
  },
  {
    key: "orientation",
    label: "Orientation",
    category: "numeric",
    valueType: "select",
    operators: ["eq"],
    defaultOperator: "eq",
    defaultValue: "portrait",
    options: [
      { label: "Portrait", value: "portrait" },
      { label: "Landscape", value: "landscape" },
      { label: "Square", value: "square" },
    ],
    test: (row, _operator, value) => {
      if (row.width == null || row.height == null) return false;
      const orientation =
        row.width === row.height ? "square" : row.width > row.height ? "landscape" : "portrait";
      return orientation === value;
    },
  },
  // A picture with no embedded date is judged by its date modified, as in Observatory.
  dateField("date", "Content date", (r) => r.exif_date ?? r.file_mtime),
  dateField("added", "Added to library", createdAtSeconds),
  dateField("file_modified", "Date modified", (r) => r.file_mtime),
  filenameField((r) => r.filename),
  {
    key: "no_detections",
    label: "No detections at all",
    category: "label",
    group: "Quick filters",
    valueType: "boolean",
    operators: ["eq"],
    defaultOperator: "eq",
    defaultValue: true,
    // A face alone says nothing about the picture, so it does not count as a detection.
    test: (row) => row.detections.every((d) => d.label.startsWith("FACE_")),
  },
];

export const contentReviewFields: FieldDef<ImageFile>[] = [
  ...generalFields,
  ...LABEL_GROUPS.flatMap((g) => g.labels.map((label) => labelField(label, g.label))),
];
