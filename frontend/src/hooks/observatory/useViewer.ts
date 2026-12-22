import { useCallback, useMemo, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router";
import type { ObsEntry } from "@/types/observatory";

/**
 * The viewer's open entry lives in the URL (`?open=<relPath>`); the index is derived from it in
 * render against the entries the viewer can step through. Null when closed or when the entry
 * is not in the list (audio and missing entries are never in it).
 *
 * Opening pushes one history entry (marked in `location.state`); stepping replaces it. Closing
 * a viewer this page opened goes back, so Back from the folder is one press, not two; closing
 * one that arrived by link (no entry of ours behind it) just drops the param.
 *
 * Feed is the same viewer in its vertical, one-file-at-a-time variant. It is a second marker in
 * `location.state` (`obFeed`), so the list, the index and the history behaviour stay the
 * viewer's; `setFeed` switches the open file between the two by replacing the entry.
 */
type ViewerState = { obViewer?: true; obFeed?: true };

/** The history state for a viewer entry; undefined (no state) when it carries neither marker. */
function markers(pushed: boolean, feed: boolean): ViewerState | undefined {
  if (!pushed && !feed) return undefined;
  return { ...(pushed ? { obViewer: true } : {}), ...(feed ? { obFeed: true } : {}) };
}

/** `entries` as they were ordered in `order`; the ones it does not name go last. */
function inOrder<T extends ObsEntry>(entries: T[], order: string[] | null): T[] {
  if (!order) return entries;
  const at = new Map(order.map((path, i) => [path, i]));
  const rank = (e: ObsEntry) => at.get(e.relPath) ?? order.length;
  return [...entries].sort((a, b) => rank(a) - rank(b));
}

export function useViewer<T extends ObsEntry>(entries: T[]) {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const state = useLocation().state as ViewerState | null;
  const pushedHere = state?.obViewer === true;
  const feed = state?.obFeed === true;
  const openPath = params.get("open");
  // The order is held while a file is open: starring can re-sort the grid underneath.
  const [order, setOrder] = useState<string[] | null>(null);
  if (order !== null && openPath === null) setOrder(null);
  else if (order === null && entries.some((e) => e.relPath === openPath)) {
    setOrder(entries.map((e) => e.relPath));
  }
  const shown = useMemo(() => inOrder(entries, order), [entries, order]);
  const found = openPath === null ? -1 : shown.findIndex((e) => e.relPath === openPath);
  const index = found === -1 ? null : found;

  const write = useCallback(
    (relPath: string | null, replace: boolean, state?: ViewerState) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (relPath === null) next.delete("open");
          else next.set("open", relPath);
          return next;
        },
        { replace, state },
      );
    },
    [setParams],
  );

  const open = useCallback(
    (entry: ObsEntry) => write(entry.relPath, false, markers(true, false)),
    [write],
  );
  const openFeed = useCallback(
    (entry: ObsEntry) => write(entry.relPath, false, markers(true, true)),
    [write],
  );
  const close = useCallback(() => {
    if (pushedHere) void navigate(-1);
    else write(null, true);
  }, [pushedHere, navigate, write]);
  const step = useCallback(
    (delta: number) => {
      if (index === null) return;
      const target = shown[index + delta];
      if (target) write(target.relPath, true, markers(pushedHere, feed));
    },
    [shown, index, write, pushedHere, feed],
  );
  const setFeed = useCallback(
    (on: boolean) => {
      if (openPath !== null) write(openPath, true, markers(pushedHere, on));
    },
    [openPath, write, pushedHere],
  );

  return { entries: shown, index, feed, open, openFeed, close, step, setFeed };
}
