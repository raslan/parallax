import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useJobPoll } from "@/hooks/useJobPoll";
import { api, imageApi } from "@/lib/api";
import { getErrorMessage } from "@/lib/api/client";
import type { ScopeOptions } from "@/lib/api/scopeQuery";
import { videoMeasureCriteria } from "@/lib/coverage";
import type { CatalogueKind, Measurement } from "@/types/catalogue";

function start(
  kind: CatalogueKind,
  libraryId: number,
  measurement: Measurement,
  scope: ScopeOptions,
) {
  if (measurement === "thumbnails") {
    return kind === "video"
      ? api.warmThumbnails(libraryId, scope)
      : imageApi.warmThumbnails(libraryId, scope);
  }
  if (kind === "video" && measurement === "estimators") {
    return api.measureEstimators(libraryId, scope);
  }
  if (kind === "video") {
    return api.findDuplicates(
      libraryId,
      videoMeasureCriteria(measurement === "byte_hash" ? "byte_hash" : "phash"),
      scope,
    );
  }
  return measurement === "detections"
    ? imageApi.scanContent(libraryId, scope)
    : imageApi.extractPhash(libraryId, scope);
}

/** No folders means the whole library; each folder is taken with what is below it. */
function scopesOf(folders: string[]): ScopeOptions[] {
  return folders.length === 0 ? [{}] : folders.map((folder) => ({ folder, recurse: true }));
}

/**
 * Compute and forget one measurement of one folder's library, for the library or some folders of it.
 * Jobs of the folders run one after the other; the rows refresh as each ends.
 */
export function useCoverageActions(folderId: number) {
  const queryClient = useQueryClient();
  const queue = useRef<(() => Promise<{ job_id: number }>)[]>([]);
  const runNext = useRef<() => Promise<void>>(async () => {});
  const [working, setWorking] = useState(false);
  const [waiting, setWaiting] = useState(0);
  const refresh = useCallback(
    () => queryClient.invalidateQueries({ queryKey: ["catalogue"] }),
    [queryClient],
  );
  const poll = useJobPoll({
    onTerminal: (done) => {
      void refresh();
      if (done.status === "completed") return void runNext.current();
      queue.current = [];
      setWaiting(0);
      setWorking(false);
      if (done.status === "failed" && done.error) toast.error(done.error);
    },
  });

  const advance = async () => {
    const run = queue.current.shift();
    setWaiting(queue.current.length);
    if (!run) return setWorking(false);
    try {
      poll.start((await run()).job_id);
    } catch (e) {
      queue.current = [];
      setWaiting(0);
      setWorking(false);
      toast.error(getErrorMessage(e));
    }
  };

  useEffect(() => {
    runNext.current = advance;
  });

  const compute = async (
    kind: CatalogueKind,
    libraryId: number,
    measurement: Measurement,
    folders: string[],
  ) => {
    queue.current = scopesOf(folders).map(
      (scope) => () => start(kind, libraryId, measurement, scope),
    );
    setWorking(true);
    await runNext.current();
  };

  const forget = async (kind: CatalogueKind, measurement: Measurement, folders: string[]) => {
    try {
      for (const scope of scopesOf(folders)) {
        await api.deleteFolderMeasurement(folderId, kind, measurement, scope);
      }
    } catch (e) {
      toast.error(getErrorMessage(e));
    }
    await refresh();
  };

  return { compute, forget, running: working, waiting };
}
