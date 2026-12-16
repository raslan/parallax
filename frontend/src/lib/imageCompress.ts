import type { ImageCompressEstimateResponse, ImageCompressFormat } from "@/types/imageCompress";

// The first four helpers mirror backend/app/services/image_compress_plan.py and must stay equal
// to it (lib/imageCompress.test.ts carries the backend's cases).

export const FORMAT_LABEL: Record<ImageCompressFormat, string> = {
  same: "Same format",
  jpeg: "JPEG",
  webp: "WebP",
  png: "PNG",
};

const FORMAT_EXTENSION = { jpeg: ".jpg", webp: ".webp", png: ".png" } as const;
const JPEG_EXTENSIONS = new Set([".jpg", ".jpeg"]);
// HEIC, HEIF and AVIF are inputs only; with "same" they are saved as JPEG.
const CONVERTED_INPUT_EXTENSIONS = new Set([".heic", ".heif", ".avif"]);

/** Lowercase with a leading dot, so ".JPG", "JPG" and "jpg" all compare equal. */
function normalizeExtension(extension: string): string {
  const ext = extension.toLowerCase();
  return ext.startsWith(".") ? ext : `.${ext}`;
}

/** Extension of the compressed file. `same` keeps JPEG, PNG and WebP as they are (lowercased). */
export function outputExtension(extension: string, format: ImageCompressFormat): string {
  const ext = normalizeExtension(extension);
  if (format === "jpeg" && JPEG_EXTENSIONS.has(ext)) return ext; // already a JPEG: never rename it
  if (format !== "same") return FORMAT_EXTENSION[format];
  return CONVERTED_INPUT_EXTENSIONS.has(ext) ? ".jpg" : ext;
}

/** Size after capping the short side at `cap`; unchanged when it already fits. Exact, aspect kept. */
export function cappedSize(w: number, h: number, cap: number | null): [number, number] {
  if (!cap || !w || !h) return [w, h];
  const short = Math.min(w, h);
  if (short <= cap) return [w, h];
  const scaled = (side: number) =>
    Math.max(1, Math.floor((side * cap + Math.floor(short / 2)) / short));
  return w >= h ? [scaled(w), cap] : [cap, scaled(h)];
}

export function formatGroup(extension: string): string {
  const ext = normalizeExtension(extension).slice(1);
  if (ext === "jpeg") return "jpg";
  if (ext === "heif") return "heic";
  return ext;
}

/** A Live Photo keeps its clip only when the result is a JPEG and metadata is not stripped. */
export function liveKeepClipAllowed(
  extension: string,
  format: ImageCompressFormat,
  strip: boolean,
): boolean {
  return !strip && JPEG_EXTENSIONS.has(outputExtension(extension, format));
}

export function countConverted(
  files: { extension: string }[],
  format: ImageCompressFormat,
): number {
  return files.filter(
    (f) => outputExtension(f.extension, format) !== normalizeExtension(f.extension),
  ).length;
}

interface CompressGroupTotal {
  group: string;
  files: number;
  sizeIn: number;
  /** Null when the group has no estimate. */
  sizeOut: number | null;
  estimated: boolean;
}

export interface CompressTotals {
  /** Bytes in and out of the estimated groups only. */
  sizeIn: number;
  sizeOut: number;
  groups: CompressGroupTotal[];
  /** Groups the service could not estimate, so their files are left out of the sums. */
  notEstimated: string[];
}

function totalsFor(
  files: { extension: string; size: number }[],
  estimate: ImageCompressEstimateResponse | null,
): CompressTotals {
  const byGroup = new Map<string, { files: number; size: number }>();
  for (const f of files) {
    const g = formatGroup(f.extension);
    const row = byGroup.get(g) ?? { files: 0, size: 0 };
    row.files += 1;
    row.size += f.size;
    byGroup.set(g, row);
  }
  const totals: CompressTotals = { sizeIn: 0, sizeOut: 0, groups: [], notEstimated: [] };
  for (const [group, row] of byGroup) {
    const est = estimate?.groups[group];
    const ratio = est?.estimated && est.size_in > 0 ? est.size_out / est.size_in : null;
    if (ratio === null) {
      totals.notEstimated.push(group);
      totals.groups.push({
        group,
        files: row.files,
        sizeIn: row.size,
        sizeOut: null,
        estimated: false,
      });
      continue;
    }
    const sizeOut = Math.round(row.size * ratio);
    totals.sizeIn += row.size;
    totals.sizeOut += sizeOut;
    totals.groups.push({ group, files: row.files, sizeIn: row.size, sizeOut, estimated: true });
  }
  return totals;
}

/**
 * Per-group totals for the selection and for the whole library, each group scaled by the
 * sampled in/out ratio of its format group. Groups without an estimate are flagged, not guessed.
 */
export function aggregateEstimate(
  files: { id: number; extension: string; size: number }[],
  estimate: ImageCompressEstimateResponse | null,
  selectedIds: ReadonlySet<number>,
): { selection: CompressTotals; library: CompressTotals } {
  return {
    selection: totalsFor(
      files.filter((f) => selectedIds.has(f.id)),
      estimate,
    ),
    library: totalsFor(files, estimate),
  };
}

/** The banner for a finished job, naming deliberate skips from the `results` the runner stores. */
export function imageCompressDoneLabel(settings: string | null | undefined): string {
  let results: { output?: string | null; skipped?: string | null }[] = [];
  try {
    const parsed = (JSON.parse(settings ?? "{}") as { results?: typeof results }).results;
    if (Array.isArray(parsed)) results = parsed;
  } catch {
    // unreadable settings: the plain label
  }
  const skipped = results.filter((r) => !r.output && r.skipped);
  if (skipped.length === 0) return "Compression complete";
  const reasons = [...new Set(skipped.map((r) => r.skipped))].slice(0, 2).join("; ");
  const files = `${skipped.length} ${skipped.length === 1 ? "image was" : "images were"} skipped`;
  return `Compression complete: ${files} (${reasons})`;
}
