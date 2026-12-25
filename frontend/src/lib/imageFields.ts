import type { FieldDef } from "@/hooks/useQueryBuilder";
import { IMAGE_FORMATS } from "@/lib/codecChoices";
import type { ImageFile } from "@/types/image";
import {
  cameraField,
  codecField,
  createdAtSeconds,
  dateField,
  extensionField,
  favoriteField,
  filenameField,
  orientationField,
  resolutionField,
  sizeField,
  yesNoField,
} from "@/lib/fileFieldFactories";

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
    needs: "detections",
    category: "label",
    group,
    valueType: "percent",
    operators: ["gte", "lt"],
    defaultOperator: "gte",
    defaultValue: 70,
    test: (row, operator, value) => {
      if (row.content_scanned === false) return false;
      const threshold = (value as number) / 100;
      const match = row.detections.find((d) => d.label === label);
      const confidence = match?.confidence ?? 0;
      return operator === "gte" ? confidence >= threshold : confidence < threshold;
    },
  };
}

const generalFields: FieldDef<ImageFile>[] = [
  extensionField((r) => r.filename),
  codecField((r) => r.extension, IMAGE_FORMATS, { key: "format", label: "Format" }),
  sizeField((r) => r.size, {
    defaultValue: 5,
    presets: [
      { label: "1 MB", value: 1 },
      { label: "5 MB", value: 5 },
      { label: "20 MB", value: 20 },
      { label: "50 MB", value: 50 },
    ],
  }),
  resolutionField(
    (r) => r.width,
    (r) => r.height,
  ),
  orientationField(
    (r) => r.width,
    (r) => r.height,
  ),
  cameraField((r) => r.exif_camera),
  yesNoField("live_photo", "Live Photo", (r) => !!r.live_clip),
  // A picture with no embedded date is judged by its date modified, as in Observatory.
  dateField("date", "Content date", (r) => r.exif_date ?? r.file_mtime),
  dateField("added", "Added to library", createdAtSeconds),
  dateField("file_modified", "Date modified", (r) => r.file_mtime),
  favoriteField((r) => r.favorite),
  filenameField((r) => r.filename),
  {
    key: "no_detections",
    label: "No detections at all",
    needs: "detections",
    category: "label",
    group: "Quick filters",
    valueType: "boolean",
    operators: ["eq"],
    defaultOperator: "eq",
    defaultValue: true,
    // A face alone says nothing about the picture, so it does not count as a detection.
    test: (row) =>
      row.content_scanned !== false && row.detections.every((d) => d.label.startsWith("FACE_")),
  },
];

const EXPOSED = new Set([
  "FEMALE_BREAST_EXPOSED",
  "FEMALE_GENITALIA_EXPOSED",
  "MALE_GENITALIA_EXPOSED",
  "BUTTOCKS_EXPOSED",
]);

const statusField: FieldDef<ImageFile> = {
  key: "status",
  label: "Scan status",
  category: "numeric",
  valueType: "select",
  operators: ["eq"],
  defaultOperator: "eq",
  defaultValue: "failed",
  options: [
    { label: "Scanned", value: "scanned" },
    { label: "Failed", value: "failed" },
  ],
  test: (row, _operator, value) => row.status === value,
};

const detectionsField: FieldDef<ImageFile> = {
  key: "detections",
  label: "Detections",
  needs: "detections",
  category: "label",
  group: "Quick filters",
  valueType: "select",
  operators: ["eq"],
  defaultOperator: "eq",
  defaultValue: "any",
  options: [
    { label: "Has detections", value: "any" },
    { label: "Exposed only", value: "exposed" },
    { label: "No detections", value: "none" },
  ],
  test: (row, _operator, value) => {
    if (row.content_scanned === false) return false;
    if (value === "none") return row.detections.length === 0;
    if (value === "exposed") return row.detections.some((d) => EXPOSED.has(d.label));
    return row.detections.length > 0;
  },
};

/** The filters every image page offers. */
export const imageFields: FieldDef<ImageFile>[] = [
  ...generalFields,
  ...LABEL_GROUPS.flatMap((g) => g.labels.map((label) => labelField(label, g.label))),
  statusField,
  detectionsField,
];
