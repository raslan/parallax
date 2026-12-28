/** Child folder names by path; a path that is absent has not been loaded. */
export type FolderMap = ReadonlyMap<string, readonly string[]>;

export interface FolderRowData {
  path: string;
  /** "" for the top. */
  name: string;
  depth: number;
  open: boolean;
  /** Loaded, with nothing inside. */
  leaf: boolean;
  /** Its place among its siblings, from 1, and how many there are. */
  place: number;
  count: number;
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

const fold = (text: string) => text.normalize("NFC").toLowerCase();

const asPrefix = (top: string) => (top === "" || top.endsWith("/") ? top : `${top}/`);

const lastName = (path: string) => path.slice(path.lastIndexOf("/") + 1);

const wordsOf = (query: string) =>
  fold(query)
    .split(/[\s/]+/)
    .filter(Boolean);

export const sortNames = (names: readonly string[]) => [...names].sort(collator.compare);

export const joinPath = (parent: string, name: string) => asPrefix(parent) + name;

export const isInside = (top: string, path: string) =>
  path === top || path.startsWith(asPrefix(top));

/** `path` below `top`, or "" for the top itself. */
const relativeTo = (top: string, path: string) =>
  path === top ? "" : path.slice(asPrefix(top).length);

/** The folders above `path`, from `top` down; none when it is the top or outside it. */
export function ancestorsOf(top: string, path: string): string[] {
  if (path === top || !isInside(top, path)) return [];
  const above = [top];
  for (const name of relativeTo(top, path).split("/").slice(0, -1)) {
    above.push(joinPath(above.at(-1) ?? top, name));
  }
  return above;
}

/** The folder `path` is in; the top for the top itself. */
export const parentOf = (top: string, path: string) => ancestorsOf(top, path).at(-1) ?? top;

/** Where a folder is, from the top down, as text. `nameFor` gives each folder's shown name. */
export function folderPathText(
  top: string,
  topName: string,
  path: string,
  nameFor: (path: string, name: string) => string,
): string {
  const below = [...ancestorsOf(top, path), path].filter((p) => p !== top);
  const names = below.map((p) => nameFor(p, lastName(p)));
  if (!topName.startsWith("/")) return [topName, ...names].join(" / ");
  return names.reduce(joinPath, topName);
}

/** The map of a complete list of folders. */
export function folderMap(top: string, paths: readonly string[]): FolderMap {
  const map = new Map<string, string[]>([[top, []]]);
  for (const path of paths) map.set(path, []);
  for (const path of paths) {
    const cut = path.lastIndexOf("/");
    const parent = path.slice(0, Math.max(cut, 0));
    map.get(isInside(top, parent) ? parent : top)?.push(lastName(path));
  }
  for (const [path, names] of map) map.set(path, sortNames(names));
  return map;
}

export function visibleRows(
  top: string,
  folders: FolderMap,
  open: ReadonlySet<string>,
): FolderRowData[] {
  const rows: FolderRowData[] = [];
  const add = (path: string, name: string, depth: number, place: number, count: number) => {
    const names = folders.get(path);
    const isOpen = open.has(path);
    rows.push({ path, name, depth, open: isOpen, leaf: names?.length === 0, place, count });
    if (!isOpen || !names) return;
    names.forEach((child, i) => add(joinPath(path, child), child, depth + 1, i + 1, names.length));
  };
  add(top, "", 0, 1, 1);
  return rows;
}

/** Folders whose path holds every word, at least one of them in the folder's own name. */
export function matchFolders(top: string, paths: readonly string[], query: string): string[] {
  const words = wordsOf(query);
  if (words.length === 0) return [];
  const whole = words.join(" ");
  const found: { path: string; rank: number; depth: number }[] = [];
  for (const path of paths) {
    const folded = fold(relativeTo(top, path));
    if (!words.every((w) => folded.includes(w))) continue;
    const name = lastName(folded);
    if (!words.some((w) => name.includes(w))) continue;
    const rank = name === whole ? 0 : name.startsWith(whole) ? 1 : 2;
    found.push({ path, rank, depth: folded.split("/").length });
  }
  return found
    .sort((a, b) => a.rank - b.rank || a.depth - b.depth || collator.compare(a.path, b.path))
    .map((f) => f.path);
}

/** `name` cut into matched and unmatched parts, in its own spelling. */
export function highlight(name: string, query: string): { text: string; hit: boolean }[] {
  const letters = name.match(/\P{M}\p{M}*|\p{M}+/gu) ?? [];
  const starts: number[] = [];
  let folded = "";
  for (const letter of letters) {
    starts.push(folded.length);
    folded += fold(letter);
  }
  const hits = letters.map(() => false);
  for (const word of wordsOf(query)) {
    for (let at = folded.indexOf(word); at !== -1; at = folded.indexOf(word, at + word.length)) {
      starts.forEach((start, i) => {
        const end = starts[i + 1] ?? folded.length;
        if (start < at + word.length && end > at) hits[i] = true;
      });
    }
  }
  const parts: { text: string; hit: boolean }[] = [];
  letters.forEach((letter, i) => {
    const hit = hits[i] ?? false;
    const last = parts.at(-1);
    if (last?.hit === hit) last.text += letter;
    else parts.push({ text: letter, hit });
  });
  return parts;
}
