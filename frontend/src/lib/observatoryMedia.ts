import { observatoryUrl } from "@/lib/api/observatory";
import type { ObsEntry, ObsFolder, ObsThumbSize } from "@/types/observatory";

/** A WebP preview (longest edge `size`): 240 filmstrip, 480 grid tile, 960 hero or large cover. */
export function thumbnailUrl(relPath: string, size: ObsThumbSize, rootId?: number): string {
  return observatoryUrl("thumbnail", { path: relPath, size, root: rootId });
}

/** The original file's bytes (a HEIC photo comes as a JPEG copy); also the audio and video source. */
export function fileUrl(relPath: string, rootId?: number): string {
  return observatoryUrl("file", { path: relPath, root: rootId });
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

const HEX = /^#[0-9a-f]{6}$/i;

/** A folder's cover colour (`#rrggbb` from the server) if it is one; undefined falls back to the accent. */
export function coverColor(color: string | null): string | undefined {
  return color !== null && HEX.test(color) ? color : undefined;
}

/**
 * The inline style that feeds the `ob-glow-cover*` halos. A cover colour is DATA, not a theme token (spec,
 * "Design system"): it enters only here, through a style prop on the element, never as a literal.
 */
export function coverStyle(color: string | null): React.CSSProperties {
  const c = coverColor(color);
  return c ? ({ "--ob-cover": c } as React.CSSProperties) : {};
}

/**
 * The picture a folder shows: the cover you picked, else its newest photo or video, else the
 * automatic cover. The one place this choice is made.
 */
export function folderImage(f: Pick<ObsFolder, "cover" | "coverPicked" | "latest">): string | null {
  return f.coverPicked ? f.cover : (f.latest ?? f.cover);
}

/** Width over height as displayed: the scanner already stores the size after EXIF rotation. */
export function entryAspect(e: ObsEntry): number {
  return e.width && e.height ? e.width / e.height : 1;
}
