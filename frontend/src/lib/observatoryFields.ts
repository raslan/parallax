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

/** The stored size is already the displayed one (the scanner swaps it for EXIF 5-8). */
const shownWidth = (e: ObsEntry) => e.width;
const shownHeight = (e: ObsEntry) => e.height;

/** The three dates: what the file says, when a scan first saw it, the file's own mtime. A file
 * with no content date or no scan time yet is judged by its modified time, as the sorts do. */
const dateFields: FieldDef<ObsEntry>[] = [
  dateField("takenAt", "Content date", (e) => e.takenAt ?? e.mtime),
  dateField("addedAt", "Added to library", (e) => e.addedAt ?? e.mtime),
  dateField("mtime", "Date modified", (e) => e.mtime),
];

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
  ...dateFields,
  durationField((e) => e.duration),
  resolutionField(shownWidth, shownHeight),
  orientationField(shownWidth, shownHeight),
];

/** The Library drops audio (it has its own page), so its Kind filter does not offer it. */
export const libraryFields: FieldDef<ObsEntry>[] = observatoryFields.map((f) =>
  f.key === "kind" ? { ...f, options: f.options?.filter((o) => o.value !== "audio") } : f,
);

/** What a recording has to filter on (no dimensions): the Audio page's sheet. */
export const audioFields: FieldDef<ObsEntry>[] = [
  filenameField((e) => e.name, { label: "Name", nfc: true }),
  sizeField((e) => e.size, {
    defaultValue: 10,
    presets: [
      { label: "5 MB", value: 5 },
      { label: "50 MB", value: 50 },
      { label: "500 MB", value: 500 },
    ],
  }),
  ...dateFields,
  durationField((e) => e.duration),
];

/** The quick search box: a part of the file name, any case, accents composed or not. */
export function nameMatches(name: string, query: string): boolean {
  const q = query.normalize("NFC").trim().toLowerCase();
  return q === "" || name.normalize("NFC").toLowerCase().includes(q);
}
