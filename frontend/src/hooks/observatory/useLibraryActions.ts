import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { observatoryApi, qk } from "@/lib/api";
import { errorCode, errorDetail, getErrorMessage } from "@/lib/api/client";
import { clear, save, useCurrentRoot } from "./useCurrentRoot";

/** A failure toasts the server's own sentence (not "409: {...}"); the caller still sees the rejection. */
const reported = {
  meta: { skipErrorToast: true },
  onError: (e: unknown) => {
    toast.error(errorDetail(e, getErrorMessage(e)));
  },
};

/**
 * Every change to the set of Observatory libraries, as promise-returning functions. Each one
 * refreshes the library list (and the removed list, where it changes). Removing the current
 * library makes the first remaining one current, so the settings page does not show the "no
 * longer there" notice; removing the last one (or all) forgets the saved choice. A failure toasts
 * the server's message and rejects, so a caller that does not care catches it.
 */
export function useLibraryActions() {
  const qc = useQueryClient();
  const { rootId, roots } = useCurrentRoot();

  const refresh = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: qk.observatory.roots() }),
      qc.invalidateQueries({ queryKey: qk.observatory.removedRoots() }),
    ]);
  };

  const add = useMutation({
    mutationFn: (path: string) => observatoryApi.addRoot(path),
    // The dialog shows a refusal (overlap, not found) inline.
    meta: { skipErrorToast: true },
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: ({ id, keep }: { id: number; keep: boolean }) =>
      observatoryApi.removeRoot(id, keep),
    ...reported,
    onSuccess: async (_, { id }) => {
      if (id === rootId) {
        // The saved choice must not name a library that is gone (it would show the stale notice).
        const next = roots.find((r) => r.id !== id);
        if (next) save(next.id);
        else clear();
      }
      await refresh();
    },
  });
  const removeAll = useMutation({
    mutationFn: (keep: boolean) => observatoryApi.removeAllRoots(keep),
    ...reported,
    onSuccess: async () => {
      clear();
      await refresh();
    },
  });
  const restore = useMutation({
    mutationFn: (id: number) => observatoryApi.restoreRoot(id),
    ...reported,
    onSuccess: refresh,
  });
  const deleteForGood = useMutation({
    mutationFn: (id: number) => observatoryApi.deleteRootData(id),
    ...reported,
    onSuccess: refresh,
  });
  const setAudioStart = useMutation({
    mutationFn: ({ id, folder }: { id: number; folder: string | null }) =>
      observatoryApi.patchRoot(id, { audioStart: folder }),
    ...reported,
    onSuccess: refresh,
  });
  const rescan = useMutation({
    ...reported,
    // "Already running" is not a failure: say so and let the poll show it.
    mutationFn: async (id: number) => {
      try {
        return await observatoryApi.scan(id);
      } catch (e) {
        if (errorCode(e) === "scan_active") return null;
        throw e;
      }
    },
    onSuccess: async (started) => {
      if (!started) toast.info("A scan is already running");
      await qc.invalidateQueries({ queryKey: qk.observatory.roots() });
    },
  });
  const refreshData = useMutation({
    ...reported,
    mutationFn: async (id: number) => {
      try {
        return await observatoryApi.refresh(id);
      } catch (e) {
        if (errorCode(e) === "scan_active") return null;
        throw e;
      }
    },
    onSuccess: async (started) => {
      if (started) toast.success("Refreshing file data");
      else toast.info("A scan is already running");
      await qc.invalidateQueries({ queryKey: qk.observatory.roots() });
    },
  });
  const clearCache = useMutation({ mutationFn: () => observatoryApi.clearCache(), ...reported });

  return {
    add: add.mutateAsync,
    remove: (id: number, keep: boolean) => remove.mutateAsync({ id, keep }),
    restore: restore.mutateAsync,
    removeAll: removeAll.mutateAsync,
    deleteForGood: deleteForGood.mutateAsync,
    setAudioStart: (id: number, folder: string | null) => setAudioStart.mutateAsync({ id, folder }),
    rescan: rescan.mutateAsync,
    refreshData: refreshData.mutateAsync,
    clearCache: clearCache.mutateAsync,
    /** Any change in flight (the buttons wait on it). */
    pending:
      add.isPending ||
      remove.isPending ||
      removeAll.isPending ||
      restore.isPending ||
      deleteForGood.isPending ||
      setAudioStart.isPending ||
      rescan.isPending ||
      refreshData.isPending ||
      clearCache.isPending,
    /** The last failed add, for the picker to show. */
    addError: add.error,
    resetAdd: add.reset,
  };
}
