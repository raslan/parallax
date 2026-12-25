import type { FieldDef, Operator } from "@/hooks/useQueryBuilder";
import { dateCutoffSeconds, type DateValue } from "@/lib/dateValue";
import { languageLabel } from "@/lib/audioTracks";
import type { CodecChoice } from "@/lib/codecChoices";
import { parseServerDate } from "@/lib/format";
import { extensionOf } from "@/lib/path";

/**
 * Field factories shared by the file filter registries (`videoFields`, `imageFields`,
 * `audioFields`, `organizeFields`), so "Duration", "File size", "Resolution",
 * "Orientation", the date fields and "Filename" mean the same thing on every page.
 * Each takes a getter over the page's own row shape; a getter returning null /
 * undefined (missing metadata) makes the clause not match.
 */

type Num = number | null | undefined;

export function bigramSimilarity(a: string, b: string): number {
  const s = a.toLowerCase();
  const t = b.toLowerCase();
  if (t.length === 0) return 1;
  if (s.length < 2 || t.length < 2) return s.includes(t) ? 1 : 0;
  const bigrams = (str: string) => {
    const set = new Map<string, number>();
    for (let i = 0; i < str.length - 1; i++) {
      const bg = str.slice(i, i + 2);
      set.set(bg, (set.get(bg) ?? 0) + 1);
    }
    return set;
  };
  const sa = bigrams(s);
  const tb = bigrams(t);
  let intersection = 0;
  for (const [bg, cnt] of tb) intersection += Math.min(cnt, sa.get(bg) ?? 0);
  return (2 * intersection) / (s.length - 1 + t.length - 1);
}

function nameWords(filename: string): string[] {
  const stem = filename.replace(/(?<=[^.])\.[^.]*$/, "");
  return stem
    .toLowerCase()
    .split(/[ ._-]+/)
    .filter(Boolean);
}

/** Share of words two filenames have in common (Dice), for Duplicates. Ported in `duplicates.py`. */
export function nameSimilarity(a: string, b: string): number {
  const wa = nameWords(a);
  const wb = nameWords(b);
  if (wa.length === 0 || wb.length === 0) return 0;
  const left = new Map<string, number>();
  for (const w of wa) left.set(w, (left.get(w) ?? 0) + 1);
  let shared = 0;
  for (const w of wb) {
    const count = left.get(w) ?? 0;
    if (count > 0) {
      shared++;
      left.set(w, count - 1);
    }
  }
  return (2 * shared) / (wa.length + wb.length);
}

const compare = (actual: number, operator: Operator, v: number) =>
  operator === "eq" ? actual === v : operator === "gt" ? actual > v : actual < v;

export function numberField<T>(
  get: (row: T) => Num,
  field: Pick<FieldDef<T>, "key" | "label" | "defaultOperator" | "unitLabel"> & {
    defaultValue: number;
    presets?: { label: string; value: number }[];
    operators?: Operator[];
  },
): FieldDef<T> {
  return {
    category: "numeric",
    valueType: "number",
    operators: ["gt", "lt"],
    ...field,
    test: (row, operator, value) => {
      const n = get(row);
      return n != null && compare(n, operator, value as number);
    },
  };
}

/** `get` gives bits per second; the filter reads in kbps. */
export function bitrateField<T>(
  get: (row: T) => Num,
  defaultValue: number,
  presets: number[],
): FieldDef<T> {
  return numberField(
    (row) => {
      const bits = get(row);
      return bits == null ? null : bits / 1000;
    },
    {
      key: "bitrate",
      label: "Bitrate",
      defaultOperator: "gt",
      defaultValue,
      unitLabel: "kbps",
      presets: presets.map((value) => ({ label: value.toLocaleString("en"), value })),
    },
  );
}

/** `get` gives Hz; the filter reads in kHz. */
export function sampleRateField<T>(get: (row: T) => Num): FieldDef<T> {
  return numberField(
    (row) => {
      const hz = get(row);
      return hz == null ? null : hz / 1000;
    },
    {
      key: "sample_rate",
      label: "Sample rate",
      operators: ["gt", "lt", "eq"],
      defaultOperator: "lt",
      defaultValue: 44.1,
      unitLabel: "kHz",
      presets: [22.05, 44.1, 48, 96].map((value) => ({ label: String(value), value })),
    },
  );
}

/** Mono, stereo or more, from a channel count. */
export function channelsField<T>(get: (row: T) => Num): FieldDef<T> {
  return {
    key: "channels",
    label: "Audio channels",
    category: "numeric",
    valueType: "select",
    operators: ["eq", "neq"],
    defaultOperator: "eq",
    defaultValue: "mono",
    options: [
      { label: "Mono", value: "mono" },
      { label: "Stereo", value: "stereo" },
      { label: "Surround", value: "surround" },
    ],
    test: (row, operator, value) => {
      const n = get(row);
      if (!n) return false;
      const layout = n === 1 ? "mono" : n === 2 ? "stereo" : "surround";
      return (layout === value) === (operator !== "neq");
    },
  };
}

const typed = (value: unknown) =>
  ((value as { text?: string } | null)?.text ?? "").normalize("NFC").trim().toLowerCase();

const TYPED = {
  category: "numeric",
  valueType: "text",
  operators: ["eq", "neq"],
  defaultOperator: "eq",
  defaultValue: { text: "" },
} as const;

export function extensionField<T>(getName: (row: T) => string): FieldDef<T> {
  return {
    ...TYPED,
    operators: [...TYPED.operators],
    key: "extension",
    label: "Extension",
    test: (row, operator, value) => {
      const q = typed(value).replace(/^\./, "");
      if (!q) return true;
      return (extensionOf(getName(row)).toLowerCase() === q) === (operator !== "neq");
    },
  };
}

/**
 * Whether a file has a track in a language, typed as its name or the start of one ("jap"), or as
 * its code. `get` gives the tracks' codes ("" for a track that names none), or null when unknown.
 */
export function languageField<T>(
  key: string,
  label: string,
  get: (row: T) => string[] | null | undefined,
): FieldDef<T> {
  return {
    ...TYPED,
    operators: [...TYPED.operators],
    key,
    label,
    test: (row, operator, value) => {
      const codes = get(row);
      if (!codes) return false;
      const q = typed(value);
      if (!q) return true;
      const spoken = (code: string) =>
        code === q ||
        languageLabel(code).toLowerCase().startsWith(q) ||
        languageLabel(code).toLowerCase().includes(` ${q}`);
      return codes.some(spoken) === (operator !== "neq");
    },
  };
}

export function cameraField<T>(get: (row: T) => string | null | undefined): FieldDef<T> {
  return {
    ...TYPED,
    key: "camera",
    label: "Camera",
    operators: ["contains", "not_contains"],
    defaultOperator: "contains",
    test: (row, operator, value) => {
      const camera = get(row)?.toLowerCase();
      return !!camera && camera.includes(typed(value)) === (operator !== "not_contains");
    },
  };
}

export function durationField<T>(get: (row: T) => Num): FieldDef<T> {
  return {
    key: "duration",
    label: "Duration",
    category: "numeric",
    valueType: "number",
    operators: ["gt", "lt"],
    defaultOperator: "lt",
    defaultValue: 30,
    unitLabel: "seconds",
    test: (row, operator, value) => {
      const d = get(row);
      if (d == null) return false;
      return compare(d, operator, value as number);
    },
  };
}

export const favoriteField = <T>(get: (row: T) => boolean): FieldDef<T> =>
  yesNoField("favorite", "Observatory favorite", get);

export function yesNoField<T>(key: string, label: string, get: (row: T) => boolean): FieldDef<T> {
  return {
    key,
    label,
    category: "numeric",
    valueType: "boolean",
    operators: ["eq", "neq"],
    defaultOperator: "eq",
    defaultValue: true,
    test: (row, operator) => get(row) === (operator !== "neq"),
  };
}

/** When a scan first saw a row ("Added to library"): its `created_at` as unix seconds. */
export function createdAtSeconds(row: { created_at: string }): number {
  return parseServerDate(row.created_at).getTime() / 1000;
}

/** A date compared against an "N days ago" / absolute cutoff (gt = after, lt = before). */
export function dateField<T>(key: string, label: string, get: (row: T) => Num): FieldDef<T> {
  return {
    key,
    label,
    category: "numeric",
    valueType: "date_offset",
    operators: ["gt", "lt"],
    defaultOperator: "lt",
    defaultValue: { n: 30, unit: "days" },
    test: (row, operator, value) => {
      const t = get(row);
      if (t == null) return false;
      const cutoff = dateCutoffSeconds(value as DateValue);
      return operator === "gt" ? t > cutoff : t < cutoff;
    },
  };
}

export function sizeField<T>(
  get: (row: T) => number,
  { defaultValue, presets }: { defaultValue: number; presets: { label: string; value: number }[] },
): FieldDef<T> {
  return {
    key: "size",
    label: "File size",
    category: "numeric",
    valueType: "number",
    operators: ["gt", "lt"],
    defaultOperator: "gt",
    defaultValue,
    unitLabel: "MB",
    presets,
    test: (row, operator, value) => compare(get(row) / (1024 * 1024), operator, value as number),
  };
}

export function orientationField<T>(
  getWidth: (row: T) => Num,
  getHeight: (row: T) => Num,
): FieldDef<T> {
  return {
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
      const w = getWidth(row);
      const h = getHeight(row);
      if (w == null || h == null) return false;
      const orientation = w === h ? "square" : w > h ? "landscape" : "portrait";
      return orientation === value;
    },
  };
}

/**
 * A choice among codecs (or picture formats) by readable name. A file with several tracks gives a
 * list: "is" means one of them, "is not" means none.
 */
export function codecField<T>(
  get: (row: T) => string | string[] | null | undefined,
  choices: CodecChoice[],
  { key = "codec", label = "Codec" }: { key?: string; label?: string } = {},
): FieldDef<T> {
  const other = choices.find((c) => c.ids.length === 0)?.value;
  return {
    key,
    label,
    category: "numeric",
    valueType: "select",
    operators: ["eq", "neq"],
    defaultOperator: "eq",
    defaultValue: choices[0]!.value,
    options: choices.map((c) => ({ label: c.label, value: c.value })),
    test: (row, operator, value) => {
      const stored = get(row);
      if (!stored) return false;
      const choiceOf = (codec: string) =>
        choices.find((c) => c.ids.some((id) => codec.toLowerCase().startsWith(id)))?.value ?? other;
      return [stored].flat().some((c) => choiceOf(c) === value) === (operator !== "neq");
    },
  };
}

/**
 * Shortest side of the frame in px (1080p = 1080 whether the clip is landscape or
 * portrait), with the usual 4K…480p presets.
 */
export function resolutionField<T>(
  getWidth: (row: T) => Num,
  getHeight: (row: T) => Num,
): FieldDef<T> {
  return {
    key: "resolution",
    label: "Resolution",
    category: "numeric",
    valueType: "number",
    operators: ["gt", "lt"],
    defaultOperator: "lt",
    defaultValue: 480,
    unitLabel: "px short side",
    presets: [
      { label: "4K/UHD", value: 2160 },
      { label: "1440p", value: 1440 },
      { label: "1080p", value: 1080 },
      { label: "720p", value: 720 },
      { label: "480p", value: 480 },
    ],
    test: (row, operator, value) => {
      const w = getWidth(row);
      const h = getHeight(row);
      if (w == null || h == null) return false;
      return compare(Math.min(w, h), operator, value as number);
    },
  };
}

// One compiled regex is reused across the rows of a filter pass.
let cachedSource: string | null = null;
let cachedRegex: RegExp | null = null;

/** Case-insensitive regex, or null when the pattern is invalid (matches nothing). */
function compileRegex(source: string): RegExp | null {
  if (source !== cachedSource) {
    cachedSource = source;
    try {
      cachedRegex = new RegExp(source, "iu");
    } catch {
      try {
        cachedRegex = new RegExp(source, "i");
      } catch {
        cachedRegex = null;
      }
    }
  }
  return cachedRegex;
}

/**
 * The filename search: case-insensitive, the query trimmed; `fuzzy_contains` is the
 * bigram similarity against the clause's threshold (default 40%). An invalid `regex`
 * matches nothing and never throws, and the pattern itself is not trimmed. Both sides
 * are NFC normalised, so decomposed macOS names match composed queries.
 */
export function filenameField<T>(get: (row: T) => string, key = "filename"): FieldDef<T> {
  const norm = (s: string) => s.normalize("NFC");
  return {
    key,
    label: "Filename",
    category: "search",
    valueType: "text",
    operators: [
      "contains",
      "not_contains",
      "fuzzy_contains",
      "starts_with",
      "ends_with",
      "eq",
      "regex",
    ],
    defaultOperator: "contains",
    defaultValue: { text: "" },
    test: (row, operator, value) => {
      const v = value as { text: string; threshold?: number };
      const raw = norm(v.text);
      const q = raw.trim().toLowerCase();
      if (!q) return true;
      if (operator === "regex") {
        const re = compileRegex(raw);
        return re ? re.test(norm(get(row))) : false;
      }
      const name = norm(get(row)).toLowerCase();
      switch (operator) {
        case "fuzzy_contains":
          return bigramSimilarity(name, q) >= (v.threshold ?? 40) / 100;
        case "not_contains":
          return !name.includes(q);
        case "starts_with":
          return name.startsWith(q);
        case "ends_with":
          return name.endsWith(q);
        case "eq":
          return name === q;
        default:
          return name.includes(q);
      }
    },
  };
}
