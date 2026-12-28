import { useDeferredValue, useEffect, useEffectEvent, useMemo, useState } from "react";
import {
  ancestorsOf,
  isInside,
  matchFolders,
  parentOf,
  visibleRows,
  type FolderMap,
  type FolderRowData,
} from "@/lib/folderTree";

/**
 * Which folders of a tree are open, which row the keyboard is on, and what a search finds.
 * `onOpen` is called for each open folder `folders` does not hold yet.
 */
export function useFolderTree({
  top,
  folders,
  all,
  value,
  start,
  onOpen,
  paths = false,
}: {
  top: string;
  folders: FolderMap;
  all: readonly string[] | undefined;
  value: string | null;
  start?: string;
  onOpen?: (path: string) => void;
  /** Text starting with "/" is a path, not a search. */
  paths?: boolean;
}) {
  const place = value ?? start ?? top;
  const reveal = () => [top, ...ancestorsOf(top, place)];
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set(reveal()));
  const [active, setActive] = useState(place);
  const [query, setQueryText] = useState("");
  const [shown, setShown] = useState({ top, value });

  // A choice made elsewhere (a search result, a typed path) is opened to in the tree.
  if (shown.top !== top || shown.value !== value) {
    setShown({ top, value });
    setOpen(new Set([...open, ...reveal()]));
    if (shown.value !== value) setActive(place);
  }

  const load = useEffectEvent((path: string) => onOpen?.(path));
  useEffect(() => {
    for (const path of open) if (isInside(top, path) && !folders.has(path)) load(path);
  }, [open, folders, top]);

  const text = useDeferredValue(query.trim());
  const searching = text !== "" && !(paths && text.startsWith("/"));
  const tree = useMemo(() => visibleRows(top, folders, open), [top, folders, open]);
  const found = useMemo(
    () =>
      (searching ? matchFolders(top, all ?? [], text) : []).map(
        (path, i, matches): FolderRowData => ({
          path,
          name: path.slice(path.lastIndexOf("/") + 1),
          depth: 0,
          open: false,
          leaf: true,
          place: i + 1,
          count: matches.length,
        }),
      ),
    [top, all, text, searching],
  );

  // Clearing a search goes back to the chosen folder, or to the row last used without one.
  const setQuery = (next: string) => {
    setQueryText(next);
    if (next.trim() !== "" || query.trim() === "") return;
    const back = value ?? active;
    setActive(back);
    setOpen(new Set([...open, ...ancestorsOf(top, back)]));
  };

  const setFolderOpen = (path: string, isOpen: boolean) => {
    const next = new Set(open);
    if (isOpen) next.add(path);
    else next.delete(path);
    setOpen(next);
  };

  const rows = searching ? found : tree;
  // The row itself, or the nearest folder above it that still shows.
  const near = [active, ...ancestorsOf(top, active).reverse()];
  const at = near.map((path) => rows.findIndex((r) => r.path === path)).find((i) => i >= 0) ?? 0;

  /** Handles an arrow, Home or End; false for any other key. */
  const moveKey = (key: string): boolean => {
    const row = rows[at];
    if (!row) return false;
    const go = (i: number) => {
      const next = rows[Math.min(Math.max(i, 0), rows.length - 1)];
      if (next) setActive(next.path);
      return true;
    };
    if (key === "ArrowDown") return go(at + 1);
    if (key === "ArrowUp") return go(at - 1);
    if (key === "Home") return go(0);
    if (key === "End") return go(rows.length - 1);
    if (searching || row.leaf) {
      if (key !== "ArrowLeft" || searching) return false;
      setActive(parentOf(top, row.path));
      return true;
    }
    if (key === "ArrowRight" && row.open) return go(at + 1);
    if (key === "ArrowLeft" && !row.open) setActive(parentOf(top, row.path));
    else if (key === "ArrowRight" || key === "ArrowLeft") {
      setFolderOpen(row.path, key === "ArrowRight");
    } else return false;
    return true;
  };

  return { rows, at, query, setQuery, text, searching, active, setActive, setFolderOpen, moveKey };
}
