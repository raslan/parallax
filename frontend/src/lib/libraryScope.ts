import type { CatalogueKind, CatalogueRow } from "@/types/catalogue";
import type { Counts, FolderNodeInfo } from "@/types/organize";

export type Scope = "all" | "folder" | "recurse";

export interface FolderView {
  folders: FolderNodeInfo[];
  files: CatalogueRow[];
}

const COUNT_KEY: Record<CatalogueKind, "videos" | "images" | "audio"> = {
  video: "videos",
  image: "images",
  audio: "audio",
};

/** A folder path as the rows write it: NFC, no leading, trailing or doubled slashes. */
function clean(folder: string): string {
  return folder.normalize("NFC").split("/").filter(Boolean).join("/");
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
  if (scope === "all") return { folders: [], files: rows };
  const base = clean(folder);
  const prefix = base ? `${base}/` : "";
  const files: CatalogueRow[] = [];
  const cards = new Map<string, FolderNodeInfo>();
  for (const row of rows) {
    if (!row.rel_path.startsWith(prefix)) continue;
    const rest = row.rel_path.slice(prefix.length);
    const slash = rest.indexOf("/");
    if (slash === -1 || scope === "recurse") files.push(row);
    if (slash === -1) continue;
    const name = rest.slice(0, slash);
    let card = cards.get(name);
    if (!card) {
      card = { name, path: `${prefix}${name}`, direct: emptyCounts(), total: emptyCounts() };
      cards.set(name, card);
    }
    add(card.total, row);
    if (rest.indexOf("/", slash + 1) === -1) add(card.direct, row);
  }
  return { folders: [...cards.values()], files };
}
