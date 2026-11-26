import type { FieldDef } from "@/hooks/useQueryBuilder";
import type { ObsEntry } from "@/types/observatory";
import {
  dateField,
  durationField,
  filenameField,
  orientationField,
  resolutionField,
  sizeField,
} from "@/lib/fileFieldFactories";

/** EXIF orientations 5-8 display with the stored width and height swapped. */
const rotated = (e: ObsEntry) => e.orientation !== null && e.orientation >= 5;
const shownWidth = (e: ObsEntry) => (rotated(e) ? e.height : e.width);
const shownHeight = (e: ObsEntry) => (rotated(e) ? e.width : e.height);

/** Filters over the cheap catalogue fields only; nothing here needs a probe or a scan. */
export const observatoryFields: FieldDef<ObsEntry>[] = [
  filenameField((e) => e.name, { label: "Name", nfc: true }),
  {
    key: "kind",
    label: "Kind",
    category: "numeric",
    valueType: "select",
    operators: ["eq"],
    defaultOperator: "eq",
    defaultValue: "video",
    options: [
      { label: "Video", value: "video" },
      { label: "Image", value: "image" },
      { label: "Audio", value: "audio" },
    ],
    test: (e, _op, value) => e.kind === value,
  },
  sizeField((e) => e.size, {
    defaultValue: 50,
    presets: [
      { label: "10 MB", value: 10 },
      { label: "100 MB", value: 100 },
      { label: "1 GB", value: 1024 },
    ],
  }),
  dateField("takenAt", "Date taken", (e) => e.takenAt),
  durationField((e) => e.duration),
  resolutionField(shownWidth, shownHeight),
  orientationField(shownWidth, shownHeight),
];

/** The Library drops audio (it has its own page), so its Kind filter does not offer it. */
export const libraryFields: FieldDef<ObsEntry>[] = observatoryFields.map((f) =>
  f.key === "kind" ? { ...f, options: f.options?.filter((o) => o.value !== "audio") } : f,
);
