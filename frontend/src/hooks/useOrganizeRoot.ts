import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { isConflict } from "@/lib/api/client";
import type { BrowseSource } from "@/lib/browseSource";
import type { ScanState } from "@/types/organize";

/**
 * A browsing page's saved root folder and the scan of it: the root query, the polled scan
 * state, the start-scan and save-root mutations, and the "folder unavailable" flag
 * (any 409, or a call the page saw answered 409 via `markGone`).
 *
 * `onReset` is what the page does when the tree it was showing is replaced (a forced
 * rescan, a new root): it clears the selection and any staged tag edits. It only runs inside callbacks, so the
 * page may pass a function declared further down.
 */
export function useOrganizeRoot({
  source,
  onReset,
}: {
  source: BrowseSource;
  onReset: () => void;
}) {
  const qc = useQueryClient();
  const routerNavigate = useNavigate();
  const [searchParams] = useSearchParams();
  const pathParam = searchParams.get("path");
  const [picking, setPicking] = useState(false);
  // A call answered 409: the root is gone. Tagged with the root it was seen on.
  const [goneRoot, setGoneRoot] = useState<string | null>(null);

  const rootQ = useQuery({ queryKey: source.rootKey, queryFn: () => source.getRoot() });
  const root = rootQ.data?.root ?? null;

  const scanQ = useQuery({
    queryKey: source.scanKey,
    queryFn: () => source.getScan(),
    enabled: !!root,
    retry: false,
    refetchInterval: (q) => (q.state.data?.status === "running" ? 500 : false),
  });

  // `force` = Rescan: always re-walk. Otherwise the backend reuses a finished scan
  // of the same root, so revisiting the page keeps listings and selection.
  const startScan = useMutation({
    mutationFn: (force: boolean) => source.startScan(force),
    meta: { skipErrorToast: true },
    onMutate: (force) => {
      if (!force) return;
      // Cached listings describe the previous scan.
      qc.removeQueries({ queryKey: source.folderKey() });
      qc.removeQueries({ queryKey: source.filesKey() });
      onReset();
    },
    onSuccess: (state: ScanState) => {
      qc.setQueryData(source.scanKey, state);
      void qc.invalidateQueries({ queryKey: source.scanKey });
    },
  });

  const saveRoot = useMutation({
    mutationFn: (path: string) => source.putRoot(path),
    onSuccess: (res) => {
      const changed = res.root !== root;
      // Back at the (new) root; replace so Back never reopens a folder of the old tree.
      if (pathParam !== null) void routerNavigate({ search: "" }, { replace: true });
      onReset();
      setGoneRoot(null);
      qc.setQueryData(source.rootKey, res);
      // Re-picking the same folder is a rescan (the PUT also dropped the server cache).
      if (!changed) startScan.mutate(true);
    },
  });

  // Ensure a scan exists whenever a (new) root is known: on mount and after
  // Change folder. Non-forced, so a cached scan of this root is reused as is.
  const scannedRoot = useRef<string | null>(null);
  const { mutate: runScan } = startScan;
  useEffect(() => {
    if (root && scannedRoot.current !== root) {
      scannedRoot.current = root;
      runScan(false);
    }
  }, [root, runScan]);

  const scan = scanQ.data;
  const scanDone = scan?.status === "done";
  const unavailable =
    !!root &&
    (isConflict(scanQ.error) ||
      isConflict(startScan.error) ||
      isConflict(rootQ.error) ||
      goneRoot === root);

  return {
    rootQ,
    root,
    scan,
    scanDone,
    unavailable,
    startScan,
    saveRoot,
    picking,
    setPicking,
    markGone: () => {
      if (root) setGoneRoot(root);
    },
  };
}
