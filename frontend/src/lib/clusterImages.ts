import { splitByKey, splitByPairwise, splitByTolerance } from "./clusterDuplicates";
import { defaultCriteria } from "./duplicateCriteria";
import { bigramSimilarity } from "./fileFieldFactories";
import { keeperFirst, pickImageKeep } from "./pickKeep";
import type { DuplicateCriteria } from "@/types/duplicate";
import type { ImageFile } from "@/types/image";

export interface ImageGroup {
  files: ImageFile[];
  keep_id: number;
}

export interface ImageClusterRequest {
  requestId: number;
  files: ImageFile[];
  criteria: DuplicateCriteria;
}

export interface ImageClusterResponse {
  requestId: number;
  groups: ImageGroup[];
}

/** Images share the video page's criteria shape and start from Visual alone. */
export function imageDefaultCriteria(): DuplicateCriteria {
  return { ...defaultCriteria(), use_size: false, use_duration: false };
}

export function anyImageCriteriaEnabled(c: DuplicateCriteria): boolean {
  return (
    c.use_size ||
    c.use_resolution ||
    c.use_content_date ||
    c.use_orientation ||
    c.use_filename ||
    c.use_phash
  );
}

function bitCount(n: number): number {
  n -= (n >>> 1) & 0x55555555;
  n = (n & 0x33333333) + ((n >>> 2) & 0x33333333);
  return (((n + (n >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

/**
 * Splits one group by fingerprints within `threshold` bits, chaining: A near B and B near C
 * makes one group. Images without a fingerprint are in none.
 */
function splitByLooks(files: ImageFile[], threshold: number): ImageFile[][] {
  const hashed = files.filter((f) => f.phash != null);
  // Two 32-bit halves each: every pair is compared, and BigInt is far too slow for that.
  const high = new Int32Array(hashed.length);
  const low = new Int32Array(hashed.length);
  hashed.forEach((f, i) => {
    const bits = BigInt.asUintN(64, BigInt(f.phash!));
    high[i] = Number(bits >> 32n) | 0;
    low[i] = Number(bits & 0xffffffffn) | 0;
  });

  const parent = hashed.map((_, i) => i);
  const root = (i: number) => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]!]!;
    return i;
  };
  for (let i = 0; i < hashed.length; i++) {
    for (let j = i + 1; j < hashed.length; j++) {
      if (bitCount(high[i]! ^ high[j]!) + bitCount(low[i]! ^ low[j]!) <= threshold) {
        parent[root(i)] = root(j);
      }
    }
  }

  const groups = new Map<number, ImageFile[]>();
  hashed.forEach((f, i) => {
    const key = root(i);
    const group = groups.get(key);
    if (group) group.push(f);
    else groups.set(key, [f]);
  });
  return [...groups.values()];
}

function orientation(f: ImageFile): string | null {
  if (f.width == null || f.height == null) return null;
  if (f.width === f.height) return "square";
  return f.width > f.height ? "landscape" : "portrait";
}

/** The image twin of `clusterDuplicates`: every enabled criterion must match. */
export function clusterImages(files: ImageFile[], c: DuplicateCriteria): ImageGroup[] {
  let groups: ImageFile[][] = [files];
  if (c.use_size) groups = splitByKey(groups, (f) => f.size);
  if (c.use_resolution) {
    groups = splitByKey(groups, (f) =>
      f.width != null && f.height != null ? `${f.width}x${f.height}` : null,
    );
  }
  if (c.use_content_date) {
    groups = splitByTolerance(
      groups,
      // A picture with no embedded date is placed by its date modified, as the filters do.
      (f) => (c.date_basis === "modified" ? f.file_mtime : (f.exif_date ?? f.file_mtime)),
      c.content_date_tolerance,
    );
  }
  if (c.use_orientation) groups = splitByKey(groups, orientation);
  if (c.use_filename) {
    groups = splitByPairwise(
      groups,
      (a, b) => (bigramSimilarity(a.filename, b.filename) >= c.filename_threshold ? 0 : 1),
      0,
    );
  }
  if (c.use_phash) groups = groups.flatMap((g) => splitByLooks(g, c.phash_threshold));

  // With no criterion, the whole set passes through as one group, as on the video page.
  const enabled = anyImageCriteriaEnabled(c);
  return groups
    .filter((g) => g.length > (enabled ? 1 : 0))
    .map((g) => {
      const keep_id = pickImageKeep(g);
      return { files: keeperFirst(g, keep_id), keep_id };
    });
}
