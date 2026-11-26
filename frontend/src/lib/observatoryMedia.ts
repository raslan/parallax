import type { ObsEntry } from "@/types/observatory";

type ThumbSize = "tile" | "cover";

/**
 * Where an entry's thumbnail comes from. Null until the backend serves thumbnails, which
 * makes every tile fall back to its tint; this is the one place that changes then.
 */
export function thumbnailUrl(relPath: string, size: ThumbSize): string | null {
  void relPath;
  void size;
  return null;
}

const hash = (s: string) => {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
};

/** A deterministic tinted block (from tokens only) standing in for a thumbnail. */
export function tintFor(key: string): string {
  const h = hash(key);
  const cat = (h % 3) + 1;
  const amount = 22 + ((h >>> 3) % 24);
  return `color-mix(in srgb, var(--px-cat-${cat}) ${amount}%, var(--px-bg-surface))`;
}

/**
 * A folder's colour name as a CSS colour for `--ob-cover`; undefined falls back to the accent.
 * Hashing the name into the --px-cat tokens is a stand-in until real cover colours arrive.
 */
export function coverColor(color: string | null): string | undefined {
  if (!color) return undefined;
  return `var(--px-cat-${(hash(color) % 3) + 1})`;
}

/** Width over height as displayed (EXIF orientations 5-8 swap the stored frame). */
export function entryAspect(e: ObsEntry): number {
  const rotated = e.orientation !== null && e.orientation >= 5;
  const w = rotated ? e.height : e.width;
  const h = rotated ? e.width : e.height;
  return w && h ? w / h : 1;
}
