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
 * Opening the page scans the root again; while that refreshes a finished scan, `treeReady`
 * stays true, and the listings are read again once it ends.
 *
 * `onReset` is what the page does on a Rescan or a new root, never on the scan of an
 * opening: it clears the selection and any staged tag edits. It only runs inside callbacks,
 * so the page may pass a function declared further down.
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

  const refreshListings = () => {
    void qc.invalidateQueries({ queryKey: source.folderKey() });
    void qc.invalidateQueries({ queryKey: source.filesKey() });
  };

  const scanQ = useQuery({
    queryKey: source.scanKey,
    queryFn: async () => {
      const next = await source.getScan();
      const last = qc.getQueryData<ScanState>(source.scanKey);
      if (last?.status === "running" && next.status !== "running") refreshListings();
      return next;
    },
    enabled: !!root,
    retry: false,
    refetchInterval: (q) => (q.state.data?.status === "running" ? 500 : false),
  });

  // `force` = Rescan: the page starts over. Otherwise it keeps what it shows meanwhile.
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
      // A small folder is scanned before the answer, so no poll ever sees it running.
      if (state.status !== "running") refreshListings();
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

  // Once per opening and per new root. The ref also holds StrictMode's second mount to one.
  const scannedRoot = useRef<string | null>(null);
  const { mutate: runScan } = startScan;
  useEffect(() => {
    if (root && scannedRoot.current !== root) {
      scannedRoot.current = root;
      runScan(false);
    }
  }, [root, runScan]);

  const scan = scanQ.data;
  const treeReady = scan?.status === "done" || !!scan?.refreshing;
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
    treeReady,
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
