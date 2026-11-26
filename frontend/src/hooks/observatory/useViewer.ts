import { useCallback } from "react";
import { useSearchParams } from "react-router";
import type { ObsEntry } from "@/types/observatory";

/**
 * The viewer's open entry lives in the URL (`?open=<relPath>`); the index is derived from it in
 * render against the entries the viewer can step through. Null when closed or when the entry
 * is not in the list (audio and missing entries are never in it).
 */
export function useViewer(entries: ObsEntry[]) {
  const [params, setParams] = useSearchParams();
  const openPath = params.get("open");
  const found = openPath === null ? -1 : entries.findIndex((e) => e.relPath === openPath);
  const index = found === -1 ? null : found;

  const write = useCallback(
    (relPath: string | null, replace: boolean) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (relPath === null) next.delete("open");
          else next.set("open", relPath);
          return next;
        },
        { replace },
      );
    },
    [setParams],
  );

  const open = useCallback((entry: ObsEntry) => write(entry.relPath, false), [write]);
  const close = useCallback(() => write(null, true), [write]);
  const step = useCallback(
    (delta: number) => {
      if (index === null) return;
      const target = entries[index + delta];
      if (target) write(target.relPath, true);
    },
    [entries, index, write],
  );

  return { index, open, close, step };
}
