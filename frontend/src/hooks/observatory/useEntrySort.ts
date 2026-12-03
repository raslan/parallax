import { useCallback, useState } from "react";
import { DEFAULT_SORT, SORT_OPTIONS, defaultSortDir } from "@/lib/observatorySort";
import type { ObsSort, ObsSortDir } from "@/types/observatory";

const STORAGE_KEY = "parallax-observatory-sort";

type EntrySort = { sort: ObsSort; dir: ObsSortDir };

/** Nothing saved yet. */
const DEFAULT: EntrySort = { sort: DEFAULT_SORT, dir: defaultSortDir(DEFAULT_SORT) };

const isSort = (v: unknown): v is ObsSort => SORT_OPTIONS.some((o) => o.value === v);
const isDir = (v: unknown): v is ObsSortDir => v === "asc" || v === "desc";

function read(): EntrySort {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT };
    const saved = JSON.parse(raw) as Partial<EntrySort>;
    if (isSort(saved.sort) && isDir(saved.dir)) return { sort: saved.sort, dir: saved.dir };
  } catch {
    // unreadable or malformed: start fresh
  }
  return { ...DEFAULT };
}

/**
 * The sort of Library and Audio: a key and a direction, remembered on this device.
 * A new key starts in its own natural direction; the toggle flips it and the choice is saved.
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
  const setSort = useCallback((sort: ObsSort) => save({ sort, dir: defaultSortDir(sort) }), [save]);
  const toggleDir = useCallback(
    () => save({ sort: state.sort, dir: state.dir === "asc" ? "desc" : "asc" }),
    [save, state.sort, state.dir],
  );
  return { sort: state.sort, dir: state.dir, setSort, toggleDir };
}
