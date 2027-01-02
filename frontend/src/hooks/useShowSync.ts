import { useEffect, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useEventSource } from "@/hooks/useEventSource";
import { api, qk } from "@/lib/api";
import type { Show, SyncSnapshot } from "@/types/shows";

/** A show's sync: the live stream, start and cancel, and reloading what it changed. */
export function useShowSync(id: number, show: Show | undefined) {
  const qc = useQueryClient();
  const [snapshot, setSnapshot] = useState<SyncSnapshot | null>(null);
  const [started, setStarted] = useState(false);
  const wasActive = useRef(false);
  const lastMove = useRef<string | null>(null);
  const moveCancelled = useRef(false);
  const failures = useRef(0);
  const staleError = useRef<string | null>(null);

  useEventSource<SyncSnapshot>(Number.isInteger(id) ? api.showSyncStreamUrl(id) : null, (snap) => {
    setSnapshot((prev) => ({ ...snap, queue: snap.queue ?? prev?.queue ?? null }));
    if (snap.active || (snap.error && snap.error !== staleError.current)) setStarted(false);
    if (wasActive.current && !snap.active) void qc.invalidateQueries({ queryKey: qk.shows() });
    wasActive.current = snap.active;
    const moved = snap.move && !snap.move.active ? `${snap.move.new} ${snap.move.error}` : null;
    if (moved && moved !== lastMove.current) void qc.invalidateQueries({ queryKey: qk.shows() });
    lastMove.current = moved;
    if (moveCancelled.current && !snap.move?.active) {
      if (!snap.move) toast.success("Move cancelled. The show is still in its old folder.");
      moveCancelled.current = false;
    }
    if (snap.queue) {
      const failed = snap.queue.filter((v) => v.state === "failed").length;
      if (failed > failures.current) {
        void qc.invalidateQueries({ queryKey: qk.showEpisodes(id) });
      }
      failures.current = failed;
    }
  });

  useEffect(() => {
    if (!started) return;
    const timer = setTimeout(() => setStarted(false), 5000);
    return () => clearTimeout(timer);
  }, [started]);

  const start = useMutation({
    mutationFn: () => api.syncShow(id),
    onSuccess: () => {
      staleError.current = snapshot?.error ?? null;
      setStarted(true);
      void qc.invalidateQueries({ queryKey: qk.show(id) });
    },
  });
  const cancel = useMutation({ mutationFn: () => api.cancelShowSync(id) });
  const cancelMove = useMutation({
    mutationFn: () => api.cancelShowFolderMove(id),
    // Before the answer: the stream may say it is done first.
    onMutate: () => {
      moveCancelled.current = true;
    },
    onError: () => {
      moveCancelled.current = false;
    },
  });
  const syncing = started || (snapshot?.active ?? show?.syncing ?? false);

  return {
    snapshot,
    syncing,
    /** A sync or a move of the folder works on the show, so nothing else may. */
    busy: syncing || (snapshot?.move?.active ?? false),
    disabled: syncing || start.isPending || (snapshot?.move?.active ?? false),
    start: () => start.mutate(),
    cancel: () => cancel.mutate(),
    cancelMove: () => cancelMove.mutate(),
  };
}
