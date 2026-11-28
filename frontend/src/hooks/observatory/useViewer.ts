import { useCallback } from "react";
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
 */
export function useViewer(entries: ObsEntry[]) {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const pushedHere = (useLocation().state as { obViewer?: boolean } | null)?.obViewer === true;
  const openPath = params.get("open");
  const found = openPath === null ? -1 : entries.findIndex((e) => e.relPath === openPath);
  const index = found === -1 ? null : found;

  const write = useCallback(
    (relPath: string | null, replace: boolean, state?: { obViewer: true }) => {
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
    (entry: ObsEntry) => write(entry.relPath, false, { obViewer: true }),
    [write],
  );
  const close = useCallback(() => {
    if (pushedHere) void navigate(-1);
    else write(null, true);
  }, [pushedHere, navigate, write]);
  const step = useCallback(
    (delta: number) => {
      if (index === null) return;
      const target = entries[index + delta];
      if (target) write(target.relPath, true, pushedHere ? { obViewer: true } : undefined);
    },
    [entries, index, write, pushedHere],
  );

  return { index, open, close, step };
}
