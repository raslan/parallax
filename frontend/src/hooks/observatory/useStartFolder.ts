import { useCallback } from "react";
import { useSearchParams } from "react-router";
import { httpStatus } from "@/lib/api/client";
import type { ObsFolderOptions } from "@/types/observatory";
import { useObservatoryFolder } from "./useObservatoryFolder";

/**
 * The open folder of a page that has a start folder. An explicit `?path=` (even an empty one, the
 * library's top) wins; without one the page opens in `start`, or at the top if that is gone.
 */
export function useStartFolder(
  start: string | null,
  opts: ObsFolderOptions,
  rootId: number | null,
) {
  const [params, setParams] = useSearchParams();
  const explicit = params.get("path");
  const wanted = explicit ?? start ?? "";
  const wantedFolder = useObservatoryFolder(wanted, opts, rootId);
  const startGone =
    explicit === null &&
    wanted !== "" &&
    wantedFolder.isError &&
    httpStatus(wantedFolder.error) === 404;
  const topFolder = useObservatoryFolder("", opts, startGone ? rootId : null);

  const openFolder = useCallback(
    (relPath: string, how?: { replace?: boolean }) => {
      // Opening a folder keeps the library in the URL and drops everything else (`open`, `focus`).
      // `replace` swaps the current entry (the open viewer's) so Back skips it.
      const next: Record<string, string> = {};
      if (rootId !== null) next.root = String(rootId);
      // With a start folder the top must be asked for, or the page would reopen the start.
      if (relPath || start) next.path = relPath;
      setParams(next, how?.replace ? { replace: true } : undefined);
    },
    [rootId, start, setParams],
  );

  return {
    path: startGone ? "" : wanted,
    folder: startGone ? topFolder : wantedFolder,
    openFolder,
  };
}
