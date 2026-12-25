import type { FieldDef, Operator } from "@/hooks/useQueryBuilder";
import type { FileDetails, OrganizeFile, OrganizeTagInfo } from "@/types/organize";
import { trackLanguage } from "@/lib/audioTracks";
import { AUDIO_CODECS, IMAGE_FORMATS, VIDEO_CODECS } from "@/lib/codecChoices";
import {
  bitrateField,
  cameraField,
  channelsField,
  codecField,
  dateField,
  durationField,
  extensionField,
  filenameField,
  languageField,
  numberField,
  orientationField,
  resolutionField,
  sampleRateField,
  sizeField,
} from "@/lib/fileFieldFactories";

type OrganizeRow = OrganizeFile & {
  details?: FileDetails | null;
  /** undefined until the file's tags have loaded; null when it has none to read. */
  tags?: OrganizeTagInfo | null;
};

const TAG_FILTERS = [
  ["title", "Title"],
  ["description", "Description"],
  ["artist", "Artist"],
  ["album", "Album"],
  ["genre", "Genre"],
  ["comment", "Comment"],
  ["date", "Date"],
] as const;

/** A loaded file's value for a tag ("" when it has none); undefined until its tags load. */
function tagValue(row: OrganizeRow, name: string): string | undefined {
  // Unloaded, or a file that cannot carry tags (a .txt is not "missing a title").
  if (row.tags === undefined || row.kind === "other") return undefined;
  return row.tags?.fields[name] ?? "";
}

/** Case-insensitive, NFC on both sides so decomposed (macOS) text matches a composed query. */
function matchText(subjectRaw: string, operator: Operator, raw: string): boolean {
  const s = subjectRaw.normalize("NFC").toLowerCase();
  const q = raw.normalize("NFC").toLowerCase();
  switch (operator) {
    case "contains":
      return s.includes(q);
    case "not_contains":
      return !s.includes(q);
    case "eq":
      return s === q;
    case "neq":
      return s !== q;
    default:
      return true;
  }
}

const codecOf = (kind: OrganizeFile["kind"]) => (r: OrganizeRow) =>
  r.kind === kind ? r.details?.codec : null;

const tracksOf = (r: OrganizeRow) => r.details?.audio_tracks;

/** Known from the file listing; every other field waits for details or tags to load. */
export const LISTED_FIELDS = new Set(["name", "extension", "kind", "size", "file_modified"]);

/**
 * Organize's filter fields: the ones the library pages have, for all three kinds of file at once,
 * then the embedded tags. A field that needs details is false until a file's details have loaded.
 */
export const organizeFields: FieldDef<OrganizeRow>[] = [
  {
    key: "kind",
    label: "Type",
    category: "numeric",
    valueType: "select",
    operators: ["eq", "neq"],
    defaultOperator: "eq",
    defaultValue: "video",
    options: [
      { label: "Video", value: "video" },
      { label: "Image", value: "image" },
      { label: "Audio", value: "audio" },
      { label: "Other", value: "other" },
    ],
    test: (row, operator, value) => (operator === "neq" ? row.kind !== value : row.kind === value),
  },
  extensionField((r) => r.name),
  sizeField((r) => r.size, {
    defaultValue: 100,
    presets: [
      { label: "10 MB", value: 10 },
      { label: "100 MB", value: 100 },
      { label: "500 MB", value: 500 },
      { label: "1 GB", value: 1000 },
    ],
  }),
  durationField((r) => r.details?.duration),
  resolutionField(
    (r) => r.details?.width,
    (r) => r.details?.height,
  ),
  orientationField(
    (r) => r.details?.width,
    (r) => r.details?.height,
  ),
  codecField(codecOf("video"), VIDEO_CODECS),
  codecField(codecOf("image"), IMAGE_FORMATS, { key: "format", label: "Format" }),
  bitrateField((r) => r.details?.bitrate, 5000, [128, 320, 5000, 10000]),
  numberField((r) => r.details?.fps, {
    key: "fps",
    label: "Framerate",
    defaultOperator: "lt",
    defaultValue: 24,
    unitLabel: "fps",
  }),
  languageField("audio_language", "Audio language", (r) =>
    tracksOf(r)?.map((t) => trackLanguage(t.language)),
  ),
  codecField(
    (r) => codecOf("audio")(r) ?? tracksOf(r)?.flatMap((t) => t.codec ?? []),
    AUDIO_CODECS,
    { key: "audio_codec", label: "Audio codec" },
  ),
  channelsField(
    (r) => r.details?.channels ?? Math.max(0, ...(tracksOf(r) ?? []).map((t) => t.channels ?? 0)),
  ),
  numberField((r) => tracksOf(r)?.length, {
    key: "audio_tracks",
    label: "Audio tracks",
    operators: ["gt", "lt", "eq"],
    defaultOperator: "gt",
    defaultValue: 1,
  }),
  sampleRateField((r) => r.details?.sample_rate),
  languageField("subtitle_language", "Embedded subtitles", (r) =>
    r.details?.subtitle_langs?.map(trackLanguage),
  ),
  cameraField((r) => r.details?.camera),
  dateField("date", "Content date", (r) => r.details && (r.details.date ?? r.mtime)),
  dateField("file_modified", "Date modified", (r) => r.mtime),
  filenameField((r) => r.name, "name"),
  // Tags stream in after the list, like details: false until a file's tags have loaded.
  ...TAG_FILTERS.map(([name, label]): FieldDef<OrganizeRow> => ({
    key: `tag_${name}`,
    label: `Tag: ${label}`,
    category: "label",
    group: "Tags",
    valueType: "text",
    operators: ["contains", "not_contains", "eq", "neq"],
    defaultOperator: "contains",
    defaultValue: { text: "" },
    test: (row, operator, value) => {
      const v = tagValue(row, name);
      if (v === undefined) return false;
      const q = ((value as { text?: string } | null)?.text ?? "").trim();
      if (!q) return true;
      return matchText(v, operator, q);
    },
  })),
  {
    key: "tag_missing",
    label: "Missing tag",
    category: "label",
    group: "Tags",
    valueType: "select",
    operators: ["eq", "neq"],
    defaultOperator: "eq",
    defaultValue: "title",
    options: TAG_FILTERS.map(([name, label]) => ({ label, value: name })),
    test: (row, operator, value) => {
      const v = tagValue(row, String(value));
      if (v === undefined) return false;
      return operator === "neq" ? v !== "" : v === "";
    },
  },
];
