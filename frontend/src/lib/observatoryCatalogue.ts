import { defaultSortDir, pixelCount } from "@/lib/fileSort";
import { naturalCompare } from "@/lib/naturalSort";
import { extensionOf } from "@/lib/path";
import type { CatalogueRow } from "@/types/catalogue";
import type {
  ObsAllEntry,
  ObsEntry,
  ObsFolder,
  ObsFolderOptions,
  ObsFolderView,
  ObsKind,
  ObsSearchResult,
  ObsSort,
  ObsSortDir,
  ObsUserData,
} from "@/types/observatory";

/**
 * Observatory's views, built from a library's catalogue rows and what you chose (favorites,
 * names, covers). Pure: the screens fetch the rows and the choices, this joins them.
 */

const ROOT_NAME = "Library";
const SEARCH_CAP = 200;
const KINDS: ObsKind[] = ["video", "image", "audio"];

type KindCounts = { video: number; image: number; audio: number };
const zero = (): KindCounts => ({ video: 0, image: 0, audio: 0 });

const parentFolder = (relPath: string) => relPath.slice(0, Math.max(0, relPath.lastIndexOf("/")));

const baseName = (relPath: string) => relPath.slice(relPath.lastIndexOf("/") + 1);

function entryOf(row: CatalogueRow, favorite: boolean): ObsEntry {
  const added = row.added_at ? Date.parse(row.added_at) / 1000 : Number.NaN;
  return {
    relPath: row.rel_path,
    name: row.name,
    kind: row.kind,
    size: row.size ?? 0,
    mtime: row.mtime ?? 0,
    width: row.width ?? null,
    height: row.height ?? null,
    duration: row.duration ?? null,
    orientation: row.orientation ?? null,
    takenAt: row.taken_at ?? null,
    addedAt: Number.isFinite(added) ? added : null,
    missing: false,
    favorite,
    liveClip: row.kind === "image" ? (row.live_clip ?? null) : null,
    row,
  };
}

const EXT_KIND: Record<string, ObsKind> = {
  mp4: "video",
  mkv: "video",
  mov: "video",
  avi: "video",
  webm: "video",
  m4v: "video",
  mp3: "audio",
  m4a: "audio",
  flac: "audio",
  wav: "audio",
  ogg: "audio",
  opus: "audio",
  aac: "audio",
};

/** A favorite whose file the catalogue no longer lists: shown dimmed, still starred. */
function stubOf(relPath: string): ObsEntry {
  const name = baseName(relPath);
  return {
    relPath,
    name,
    kind: EXT_KIND[name.slice(name.lastIndexOf(".") + 1).toLowerCase()] ?? "image",
    size: 0,
    mtime: 0,
    width: null,
    height: null,
    duration: null,
    orientation: null,
    takenAt: null,
    addedAt: null,
    missing: true,
    favorite: true,
    liveClip: null,
  };
}

type Tree = {
  direct: Map<string, KindCounts>;
  deep: Map<string, KindCounts>;
  children: Map<string, Set<string>>;
};

function buildTree(rows: CatalogueRow[]): Tree {
  const tree: Tree = { direct: new Map(), deep: new Map(), children: new Map() };
  for (const r of rows) {
    const folder = parentFolder(r.rel_path);
    const direct = tree.direct.get(folder) ?? zero();
    direct[r.kind] += 1;
    tree.direct.set(folder, direct);
    let cur = folder;
    for (;;) {
      const deep = tree.deep.get(cur) ?? zero();
      deep[r.kind] += 1;
      tree.deep.set(cur, deep);
      if (cur === "") break;
      const parent = parentFolder(cur);
      const kids = tree.children.get(parent) ?? new Set<string>();
      kids.add(cur);
      tree.children.set(parent, kids);
      cur = parent;
    }
  }
  return tree;
}

/** Each folder's newest photo or video anywhere inside it, by capture time else modified time. */
function autoCovers(rows: CatalogueRow[]): Map<string, string> {
  const best = new Map<string, { stamp: number; rel: string }>();
  for (const r of rows) {
    if (r.kind === "audio") continue;
    const stamp = r.taken_at ?? r.mtime ?? 0;
    let cur = parentFolder(r.rel_path);
    for (;;) {
      const seen = best.get(cur);
      if (!seen || stamp > seen.stamp || (stamp === seen.stamp && r.rel_path < seen.rel))
        best.set(cur, { stamp, rel: r.rel_path });
      if (cur === "") break;
      cur = parentFolder(cur);
    }
  }
  return new Map([...best].map(([folder, b]) => [folder, b.rel]));
}

export type ObsLibrary = {
  /** The files the screens list: a Live Photo's clip is left out, it shows through its photo. */
  rows: CatalogueRow[];
  hiddenClips: Set<string>;
  tree: Tree;
  autos: Map<string, string>;
  aliases: Map<string, string>;
  covers: Map<string, { path: string; color: string | null }>;
  favorites: Set<string>;
};

/** Everything the views need, from a library's rows and your choices. Build once per change. */
export function buildLibrary(all: CatalogueRow[], data: ObsUserData): ObsLibrary {
  const hiddenClips = new Set<string>();
  for (const r of all) if (r.kind === "image" && r.live_clip) hiddenClips.add(r.live_clip);
  const rows =
    hiddenClips.size === 0
      ? all
      : all.filter((r) => r.kind === "image" || !hiddenClips.has(r.rel_path));
  const covers = new Map<string, { path: string; color: string | null }>();
  for (const c of data.covers) if (c.path) covers.set(c.folder, { path: c.path, color: c.color });
  return {
    rows,
    hiddenClips,
    tree: buildTree(rows),
    autos: autoCovers(rows),
    aliases: new Map(data.aliases.map((a) => [a.folder, a.name])),
    covers,
    favorites: new Set(data.favorites.map((f) => f.path)),
  };
}

function folderOf(lib: ObsLibrary, rel: string): ObsFolder {
  const picked = lib.covers.get(rel);
  const counts = lib.tree.direct.get(rel) ?? zero();
  const inside = lib.tree.deep.get(rel) ?? zero();
  return {
    relPath: rel,
    name: rel === "" ? ROOT_NAME : baseName(rel),
    alias: rel === "" ? null : (lib.aliases.get(rel) ?? null),
    cover: picked ? picked.path : (lib.autos.get(rel) ?? null),
    coverPicked: picked !== undefined,
    color: picked ? picked.color : null,
    counts: { ...counts, folders: lib.tree.children.get(rel)?.size ?? 0 },
    inside: { ...inside },
  };
}

const display = (f: ObsFolder) => f.alias ?? f.name;
const byFolderName = (a: ObsFolder, b: ObsFolder) =>
  naturalCompare(display(a), display(b)) || (a.relPath < b.relPath ? -1 : 1);

function sortValue(e: ObsEntry, sort: ObsSort): number | string | null {
  switch (sort) {
    case "extension":
      return extensionOf(e.name);
    case "size":
      return e.size;
    case "duration":
      return e.duration;
    case "resolution":
      return pixelCount(e.width, e.height);
    case "codec":
      return e.kind === "image" ? null : (e.row?.codec ?? null);
    case "bitrate":
      return e.row?.bitrate ?? null;
    case "fps":
      return e.row?.fps ?? null;
    case "added":
      return e.addedAt ?? e.mtime;
    case "modified":
      return e.mtime;
    default:
      return e.takenAt ?? e.mtime;
  }
}

type SortOptions = { sort?: ObsSort; dir?: ObsSortDir; favoritesFirst?: boolean };

function sortEntries<T extends ObsEntry>(
  entries: T[],
  { sort = "name", dir, favoritesFirst }: SortOptions,
): T[] {
  const sorted = sortByKey(entries, sort, dir);
  if (!favoritesFirst) return sorted;
  return [...sorted.filter((e) => e.favorite), ...sorted.filter((e) => !e.favorite)];
}

/** The natural name breaks every tie; a file with no value for the key stays last either way. */
function sortByKey<T extends ObsEntry>(entries: T[], sort: ObsSort, dir?: ObsSortDir): T[] {
  const desc = (dir ?? defaultSortDir(sort)) === "desc";
  const byName = [...entries].sort((a, b) => naturalCompare(a.name, b.name));
  if (sort === "name") return desc ? byName.reverse() : byName;
  const valued: [number | string, T][] = [];
  const unvalued: T[] = [];
  for (const e of byName) {
    const v = sortValue(e, sort);
    if (v === null) unvalued.push(e);
    else valued.push([v, e]);
  }
  const sign = desc ? -1 : 1;
  valued.sort(([a], [b]) => (a < b ? -sign : a > b ? sign : 0));
  return [...valued.map(([, e]) => e), ...unvalued];
}

/** One folder: its crumbs, subfolders (always A to Z) and files. Null when no file is in or below it. */
export function folderView(
  lib: ObsLibrary,
  path: string,
  opts: ObsFolderOptions,
): ObsFolderView | null {
  if (path !== "" && !lib.tree.deep.has(path)) return null;
  const subfolders = [...(lib.tree.children.get(path) ?? [])]
    .map((rel) => folderOf(lib, rel))
    .sort(byFolderName);
  const here = lib.rows
    .filter((r) => parentFolder(r.rel_path) === path && (!opts.kind || r.kind === opts.kind))
    .map((r) => entryOf(r, lib.favorites.has(r.rel_path)));
  const parts = path ? path.split("/") : [];
  const crumbs = [{ relPath: "", name: ROOT_NAME }].concat(
    parts.map((part, i) => {
      const rel = parts.slice(0, i + 1).join("/");
      return { relPath: rel, name: lib.aliases.get(rel) ?? part };
    }),
  );
  return {
    folder: folderOf(lib, path),
    breadcrumbs: crumbs,
    subfolders,
    entries: sortEntries(here, opts),
  };
}

/** Every photo and video at or under `under` ("" for all), each with the folder it sits in. */
export function allFiles(
  lib: ObsLibrary,
  kind: "video" | "image" | undefined,
  opts: SortOptions,
  under = "",
): ObsAllEntry[] {
  const prefix = under === "" ? "" : `${under}/`;
  const list = lib.rows
    .filter(
      (r) => r.kind !== "audio" && (!kind || r.kind === kind) && r.rel_path.startsWith(prefix),
    )
    .map((r): ObsAllEntry => {
      const folder = parentFolder(r.rel_path);
      const named = lib.aliases.get(folder);
      return {
        ...entryOf(r, lib.favorites.has(r.rel_path)),
        folder,
        folderName: folder === "" ? ROOT_NAME : (named ?? baseName(folder)),
      };
    });
  return sortEntries(list, opts);
}

/** Lower-case with accents removed, so "Café" is found by "cafe". */
const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** 0 at the start, 1 at a word start, 2 anywhere, null when the text is not there. */
function rankAt(needle: string, hay: string): number | null {
  if (hay.startsWith(needle)) return 0;
  let at = hay.indexOf(needle);
  if (at < 0) return null;
  while (at >= 0) {
    if (at > 0 && " _-.([".includes(hay.charAt(at - 1))) return 1;
    at = hay.indexOf(needle, at + 1);
  }
  return 2;
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Name search: files by kind and folders by name or given name, best matches first. */
export function search(lib: ObsLibrary, q: string): ObsSearchResult {
  const out: ObsSearchResult = { folders: [], video: [], image: [], audio: [] };
  const needle = fold(q).trim();
  if (!needle) return out;
  const found: Record<ObsKind, [number, string, ObsEntry][]> = { video: [], image: [], audio: [] };
  for (const r of lib.rows) {
    const key = fold(r.name);
    const at = rankAt(needle, key);
    if (at !== null) found[r.kind].push([at, key, entryOf(r, lib.favorites.has(r.rel_path))]);
  }
  for (const kind of KINDS) {
    out[kind] = found[kind]
      .sort((a, b) => a[0] - b[0] || cmp(a[1], b[1]) || cmp(a[2].relPath, b[2].relPath))
      .slice(0, SEARCH_CAP)
      .map(([, , e]) => e);
  }
  const folders: [number, string, string][] = [];
  for (const kids of lib.tree.children.values()) {
    for (const path of kids) {
      const alias = lib.aliases.get(path);
      const ranks = [
        rankAt(needle, fold(baseName(path))),
        alias ? rankAt(needle, fold(alias)) : null,
      ];
      const best = Math.min(...ranks.filter((n): n is number => n !== null));
      if (Number.isFinite(best)) folders.push([best, fold(alias ?? baseName(path)), path]);
    }
  }
  folders.sort((a, b) => a[0] - b[0] || cmp(a[1], b[1]) || cmp(a[2], b[2]));
  out.folders = folders.slice(0, SEARCH_CAP).map(([, , p]) => folderOf(lib, p));
  return out;
}

/** The starred files, newest first; a gone file stays as a dimmed stub, a paired clip is not listed. */
export function favoriteEntries(lib: ObsLibrary, data: ObsUserData): ObsEntry[] {
  const byPath = new Map(lib.rows.map((r) => [r.rel_path, r]));
  const out: ObsEntry[] = [];
  for (const f of data.favorites) {
    const row = byPath.get(f.path);
    if (row) out.push(entryOf(row, true));
    else if (!lib.hiddenClips.has(f.path)) out.push(stubOf(f.path));
  }
  return out;
}

/** The folders that hold favorites, so a favorites screen can show their names and covers. */
export function favoriteFolders(lib: ObsLibrary, favorites: ObsEntry[]): ObsFolder[] {
  const seen = new Set(favorites.map((e) => parentFolder(e.relPath)));
  return [...seen].map((rel) => folderOf(lib, rel));
}
