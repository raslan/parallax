import type { CatalogueKind, CatalogueRow } from "@/types/catalogue";
import type { Counts, FolderNodeInfo } from "@/types/organize";

export type Scope = "all" | "folder" | "recurse";

export interface FolderView {
  folders: FolderNodeInfo[];
  files: CatalogueRow[];
  /** Everything in the open folder and below, and only the files directly in it. */
  total: Counts;
  direct: Counts;
}

const COUNT_KEY: Record<CatalogueKind, "videos" | "images" | "audio"> = {
  video: "videos",
  image: "images",
  audio: "audio",
};

/** The job options for a browse scope: none for All, else the open folder and whether to go below it. */
export function scopeOptions(scope: Scope, folder: string): { folder?: string; recurse?: boolean } {
  return scope === "all" ? {} : { folder, recurse: scope === "recurse" };
}

/** A folder path as the rows write it: NFC, no leading, trailing or doubled slashes. */
export function cleanFolder(folder: string): string {
  return folder.normalize("NFC").split("/").filter(Boolean).join("/");
}

/** The deepest folder at or above `folder` that still holds a row; "" (the root) if none does. */
export function nearestFolder(rows: CatalogueRow[], folder: string): string {
  let path = cleanFolder(folder);
  while (path) {
    const prefix = `${path}/`;
    if (rows.some((r) => r.rel_path.startsWith(prefix))) return path;
    path = path.slice(0, Math.max(0, path.lastIndexOf("/")));
  }
  return "";
}

function emptyCounts(): Counts {
  return { files: 0, images: 0, videos: 0, audio: 0, other: 0, bytes: 0 };
}

function add(counts: Counts, row: CatalogueRow) {
  counts.files += 1;
  counts[COUNT_KEY[row.kind]] += 1;
  counts.bytes += row.size ?? 0;
}

/**
 * What the browse page shows for an open folder ("" is the library root) in a scope: All lists every
 * row and no folder cards; Folder lists only the folder's own files; Recurse lists everything below it.
 * Folder and Recurse both offer a card per immediate subfolder.
 */
export function folderView(rows: CatalogueRow[], folder: string, scope: Scope): FolderView {
  const total = emptyCounts();
  const direct = emptyCounts();
  if (scope === "all") {
    for (const row of rows) {
      add(total, row);
      add(direct, row);
    }
    return { folders: [], files: rows, total, direct };
  }
  const base = cleanFolder(folder);
  const prefix = base ? `${base}/` : "";
  const files: CatalogueRow[] = [];
  const cards = new Map<string, FolderNodeInfo>();
  for (const row of rows) {
    if (!row.rel_path.startsWith(prefix)) continue;
    const rest = row.rel_path.slice(prefix.length);
    const slash = rest.indexOf("/");
    if (slash === -1 || scope === "recurse") files.push(row);
    add(total, row);
    if (slash === -1) {
      add(direct, row);
      continue;
    }
    const name = rest.slice(0, slash);
    let card = cards.get(name);
    if (!card) {
      card = { name, path: `${prefix}${name}`, direct: emptyCounts(), total: emptyCounts() };
      cards.set(name, card);
    }
    add(card.total, row);
    if (rest.indexOf("/", slash + 1) === -1) add(card.direct, row);
  }
  return { folders: [...cards.values()], files, total, direct };
}
