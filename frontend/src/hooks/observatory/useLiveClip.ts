import { useContext, useEffect, useState } from "react";
import { QueryClientContext } from "@tanstack/react-query";
import { observatoryApi } from "@/lib/api";
import { invalidateObservatory } from "./invalidateObservatory";
import type { ObsEntry } from "@/types/observatory";

/**
 * The Live Photo clip of a photo, or null. The listing already carries it for a photo the
 * server has paired; for one it has not looked at yet (`liveChecked === false`) this asks once
 * (`POST /live-clips`) when the photo is opened, and refreshes the listings if a clip turns up,
 * since the Library then hides it. Plain state rather than a query so a viewer rendered with no
 * query client still works.
 */
export function useLiveClip(entry: ObsEntry, rootId?: number): string | null {
  const qc = useContext(QueryClientContext);
  const ask = entry.kind === "image" && !entry.missing && entry.liveChecked === false;
  const key = `${rootId ?? ""}|${entry.relPath}`;
  const [answer, setAnswer] = useState<{ key: string; clip: string | null } | null>(null);

  useEffect(() => {
    if (!ask) return;
    let live = true;
    observatoryApi
      .liveClips([entry.relPath], rootId)
      .then((res) => {
        if (!live) return;
        const clip = res.clips[entry.relPath] ?? null;
        setAnswer({ key, clip });
        if (clip && qc) void invalidateObservatory(qc);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [ask, entry.relPath, rootId, key, qc]);

  if (entry.kind !== "image" || entry.missing) return null;
  if (!ask) return entry.liveClip ?? null;
  return answer?.key === key ? answer.clip : null;
}
