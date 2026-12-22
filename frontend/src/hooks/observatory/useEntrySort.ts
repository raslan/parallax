import { useCallback, useState } from "react";
import { SORT_OPTIONS, defaultSortDir } from "@/lib/observatorySort";
import type { ObsSort, ObsSortDir } from "@/types/observatory";

const STORAGE_KEY = "parallax-observatory-sort";

type EntrySort = { sort: ObsSort; dir: ObsSortDir; favoritesFirst: boolean };

/** Nothing saved yet: the newest additions first. */
const DEFAULT: EntrySort = { sort: "added", dir: "desc", favoritesFirst: false };

const isSort = (v: unknown): v is ObsSort => SORT_OPTIONS.some((o) => o.value === v);
const isDir = (v: unknown): v is ObsSortDir => v === "asc" || v === "desc";

function read(): EntrySort {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT };
    const saved = JSON.parse(raw) as Partial<EntrySort>;
    if (isSort(saved.sort) && isDir(saved.dir)) {
      return { sort: saved.sort, dir: saved.dir, favoritesFirst: saved.favoritesFirst === true };
    }
  } catch {
    // unreadable or malformed: start fresh
  }
  return { ...DEFAULT };
}

/**
 * The sort of Library, Folders and Audio: a key, a direction and Favorites first, remembered on
 * this device. A new key starts in its own natural direction; the toggle flips it.
 */
export function useEntrySort() {
  const [state, setState] = useState<EntrySort>(read);
  const save = useCallback((next: EntrySort) => {
    setState(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // storage unavailable: the choice lasts until the page closes
    }
  }, []);
  const setSort = useCallback(
    (sort: ObsSort) => save({ ...state, sort, dir: defaultSortDir(sort) }),
    [save, state],
  );
  const toggleDir = useCallback(
    () => save({ ...state, dir: state.dir === "asc" ? "desc" : "asc" }),
    [save, state],
  );
  const toggleFavoritesFirst = useCallback(
    () => save({ ...state, favoritesFirst: !state.favoritesFirst }),
    [save, state],
  );
  return { ...state, setSort, toggleDir, toggleFavoritesFirst };
}
