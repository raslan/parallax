import type { SortDir } from "@/components/FileSelectGrid";
import type { Clause } from "@/hooks/useQueryBuilder";
import type { CatalogueKind } from "@/types/catalogue";

/** What the pages of one section share. A sort that only one page has is not among it. */
export type SectionPlace = {
  clauses: Clause[];
  search: string;
  sortKey?: string;
  sortDir?: SortDir;
};

/** `lib` is null on the list of libraries, and before one was ever opened. */
type Place = {
  lib: number | null;
  path: string;
  sections: Partial<Record<CatalogueKind, SectionPlace>>;
};

/** The pages that show the files of a library, so take `?lib=` and `?path=`. */
export const SHELL_PAGES: ReadonlySet<string> = new Set([
  "/files",
  "/duplicates",
  "/compress",
  "/toolbox",
  "/splice",
  "/images",
  "/image-duplicates",
  "/image-compress",
  "/image-upscale",
  "/audio-files",
  "/audio-duplicates",
  "/audio-compress",
  "/audio-toolbox",
]);

const KEY = "parallax-place";
const EMPTY_SECTION: SectionPlace = { clauses: [], search: "" };
const listeners = new Set<() => void>();
let place: Place | null = null;

function readSection(stored: Partial<SectionPlace> | null | undefined): SectionPlace {
  return {
    clauses: Array.isArray(stored?.clauses)
      ? stored.clauses.filter((c) => typeof c?.id === "string" && typeof c.fieldKey === "string")
      : [],
    search: typeof stored?.search === "string" ? stored.search : "",
    sortKey: typeof stored?.sortKey === "string" ? stored.sortKey : undefined,
    sortDir: stored?.sortDir === "asc" || stored?.sortDir === "desc" ? stored.sortDir : undefined,
  };
}

function load(): Place {
  try {
    const stored = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as Partial<Place> | null;
    const { video, image, audio } = stored?.sections ?? {};
    return {
      lib: typeof stored?.lib === "number" ? stored.lib : null,
      path: typeof stored?.path === "string" ? stored.path : "",
      sections: {
        video: readSection(video),
        image: readSection(image),
        audio: readSection(audio),
      },
    };
  } catch {
    return { lib: null, path: "", sections: {} };
  }
}

export function readPlace(): Place {
  place ??= load();
  return place;
}

export const readSectionPlace = (kind: CatalogueKind): SectionPlace =>
  readPlace().sections[kind] ?? EMPTY_SECTION;

function write(next: Place) {
  place = next;
  try {
    sessionStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // storage unavailable: the place lasts until the page is reloaded
  }
  listeners.forEach((l) => l());
}

export function subscribePlace(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function patchSection(kind: CatalogueKind, patch: Partial<SectionPlace>): void {
  const now = readPlace();
  write({
    ...now,
    sections: { ...now.sections, [kind]: { ...readSectionPlace(kind), ...patch } },
  });
}

/** The user opened this folder. The name searches found it, so they start empty inside it. */
export function rememberFolder(lib: number | null, path: string): void {
  const now = readPlace();
  if (now.lib === lib && now.path === path) return;
  const cleared = Object.entries(now.sections).map(([k, s]) => [k, { ...s, search: "" }]);
  write({ lib, path, sections: Object.fromEntries(cleared) as Place["sections"] });
}

/** A page's address with the open library and folder added, when the page shows a library's files. */
export function withPlace(to: string): string {
  const { lib, path } = readPlace();
  if (lib === null || !SHELL_PAGES.has(to)) return to;
  const params = new URLSearchParams({ lib: String(lib) });
  if (path) params.set("path", path);
  return `${to}?${params}`;
}

/** @public Tests only: forget what is held in memory, as a reload does. */
export function reloadPlace(): void {
  place = null;
  listeners.forEach((l) => l());
}
