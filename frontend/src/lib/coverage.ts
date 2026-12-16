import { cleanFolder } from "@/lib/libraryScope";
import type { CatalogueKind, CatalogueRow, Measurement } from "@/types/catalogue";
import type { DuplicateCriteria } from "@/types/duplicate";

/** The measurements a person can compute or forget, per type. Shared audio is a Duplicates job. */
export const COVERAGE: Record<CatalogueKind, { measurement: Measurement; label: string }[]> = {
  video: [
    { measurement: "byte_hash", label: "Exact-match hash" },
    { measurement: "phash", label: "Visual fingerprint" },
    { measurement: "estimators", label: "Compression estimators" },
    { measurement: "thumbnails", label: "Thumbnails" },
  ],
  image: [
    { measurement: "phash", label: "Visual fingerprint" },
    { measurement: "detections", label: "Content detection" },
    { measurement: "thumbnails", label: "Thumbnails" },
  ],
  audio: [],
};

export interface CoverageCount {
  have: number;
  total: number;
}

function under(relPath: string, folder: string): boolean {
  return relPath.startsWith(`${cleanFolder(folder)}/`);
}

/** How many of a type's rows in the folders (all of them if none) have the measurement; each folder counts with what is below it. */
export function coverageCount(
  rows: CatalogueRow[],
  measurement: Measurement,
  folders: string[],
): CoverageCount {
  let have = 0;
  let total = 0;
  for (const row of rows) {
    if (folders.length > 0 && !folders.some((f) => under(row.rel_path, f))) continue;
    if (!row.has.includes(measurement) && !row.missing.includes(measurement)) continue;
    total += 1;
    if (row.has.includes(measurement)) have += 1;
  }
  return { have, total };
}

/** The folders that are not inside another of them: a folder always takes what is below it along. */
export function topmostFolders(paths: string[]): string[] {
  return paths.filter((p) => !paths.some((o) => o !== p && under(p, o)));
}

export interface FolderNode {
  /** "" for the library root. */
  path: string;
  name: string;
  /** Files of every type here and below. */
  files: number;
  /** Measurements these files have, and how many they could have. */
  have: number;
  total: number;
  children: FolderNode[];
}

/** The folders of a library, with what each holds and has computed at and below it. */
export function buildFolderTree(
  rowsByKind: Partial<Record<CatalogueKind, CatalogueRow[]>>,
): FolderNode {
  const root: FolderNode = { path: "", name: "", files: 0, have: 0, total: 0, children: [] };
  const nodes = new Map<string, FolderNode>([["", root]]);
  const node = (path: string): FolderNode => {
    const found = nodes.get(path);
    if (found) return found;
    const cut = path.lastIndexOf("/");
    const made: FolderNode = {
      path,
      name: path.slice(cut + 1),
      files: 0,
      have: 0,
      total: 0,
      children: [],
    };
    nodes.set(path, made);
    node(cut < 0 ? "" : path.slice(0, cut)).children.push(made);
    return made;
  };
  for (const rows of Object.values(rowsByKind)) {
    for (const row of rows ?? []) {
      let have = 0;
      let total = 0;
      for (const { measurement } of COVERAGE[row.kind]) {
        if (row.has.includes(measurement)) have += 1;
        if (row.has.includes(measurement) || row.missing.includes(measurement)) total += 1;
      }
      const cut = row.rel_path.lastIndexOf("/");
      let at: FolderNode | null = node(cut < 0 ? "" : row.rel_path.slice(0, cut));
      while (at) {
        at.files += 1;
        at.have += have;
        at.total += total;
        const up: number = at.path.lastIndexOf("/");
        at = at.path === "" ? null : node(up < 0 ? "" : at.path.slice(0, up));
      }
    }
  }
  for (const n of nodes.values()) n.children.sort((x, y) => x.name.localeCompare(y.name));
  return root;
}

/** A Duplicates request that fills in one video measurement and compares nothing. */
export function videoMeasureCriteria(measurement: "byte_hash" | "phash"): DuplicateCriteria {
  return {
    use_size: false,
    use_duration: false,
    duration_tolerance: 1,
    use_resolution: false,
    use_content_date: false,
    content_date_tolerance: 86400,
    date_basis: "content",
    use_orientation: false,
    use_bitrate: false,
    bitrate_tolerance_pct: 10,
    use_filename: false,
    filename_threshold: 0.6,
    use_byte_hash: measurement === "byte_hash",
    use_phash: measurement === "phash",
    phash_threshold: 10,
    phash_mode: "first_frame",
    phash_frames: 16,
    use_audio: false,
    audio_threshold: 0.9,
    audio_similarity: 0.75,
    audio_min_stretch: 10,
  };
}
