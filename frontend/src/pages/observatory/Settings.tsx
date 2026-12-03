import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { QueryError } from "@/components/QueryError";
import { AddLibraryPicker } from "@/components/observatory/AddLibraryPicker";
import { ChooseFolderState } from "@/components/observatory/ChooseFolderState";
import { AudioStartPicker } from "@/components/observatory/settings/AudioStartPicker";
import { DeleteForGoodDialog } from "@/components/observatory/settings/DeleteForGoodDialog";
import { LibraryList } from "@/components/observatory/settings/LibraryList";
import { RemoveAllLibrariesDialog } from "@/components/observatory/settings/RemoveAllLibrariesDialog";
import { RemoveLibraryDialog } from "@/components/observatory/settings/RemoveLibraryDialog";
import { RemovedLibraries } from "@/components/observatory/settings/RemovedLibraries";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useConfirm } from "@/hooks/useConfirm";
import { useCurrentRoot } from "@/hooks/observatory/useCurrentRoot";
import { useLibraryActions } from "@/hooks/observatory/useLibraryActions";
import { observatoryApi, qk } from "@/lib/api";
import type { ObsRemovedRoot, ObsRoot } from "@/types/observatory";

/** A failed action already toasted its message; the rejection needs no second handler. */
const noop = () => {};

const SHELL = "mx-auto max-w-3xl space-y-8 px-4 py-6";

/**
 * `/observatory/settings`: the libraries, the removed ones and the few per-library options. It is
 * not scoped to one library; "Make current" remembers the choice and opens that library.
 */
export function Settings() {
  const { roots, rootId, isLoading, error, refetch, select } = useCurrentRoot();
  const removedQuery = useQuery({
    queryKey: qk.observatory.removedRoots(),
    queryFn: () => observatoryApi.removedRoots(),
  });
  const actions = useLibraryActions();
  const confirm = useConfirm();
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<ObsRoot | null>(null);
  const [removingAll, setRemovingAll] = useState(false);
  const [deleting, setDeleting] = useState<ObsRemovedRoot | null>(null);

  if (isLoading) {
    return (
      <div role="status" aria-label="Loading" className={SHELL}>
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-40" />
      </div>
    );
  }
  if (error) {
    return (
      <div className={SHELL}>
        <QueryError error={error} onRetry={refetch} />
      </div>
    );
  }

  const removed = removedQuery.data ?? [];
  const { pending } = actions;

  /** Refresh reads every file again, so it asks first (it is slow on a big library, not risky). */
  const refreshAfterAsking = async (id: number) => {
    const name = roots.find((r) => r.id === id)?.name ?? "this library";
    const ok = await confirm({
      title: `Refresh data for “${name}”?`,
      description:
        "Reads every file again for its dates and other details, even files that have not changed. This can take a while on a big library. Your favorites, folder names and covers stay.",
      confirmText: "Refresh data",
    });
    if (ok) await actions.refreshData(id).catch(noop);
  };

  return (
    <div className={SHELL}>
      <h1 className="text-2xl font-semibold">Observatory settings</h1>

      {roots.length === 0 ? (
        <ChooseFolderState what="photos, videos and recordings" />
      ) : (
        <LibraryList
          roots={roots}
          currentId={rootId}
          busy={pending}
          onMakeCurrent={select}
          onRescan={(id) => void actions.rescan(id).catch(noop)}
          onRefresh={(id) => void refreshAfterAsking(id)}
          onRemove={setRemoving}
          onAdd={() => setAdding(true)}
          onRemoveAll={() => setRemovingAll(true)}
        />
      )}

      {removedQuery.isError ? (
        <QueryError error={removedQuery.error} onRetry={() => void removedQuery.refetch()} />
      ) : (
        <RemovedLibraries
          removed={removed}
          busy={pending}
          onRestore={(id) => void actions.restore(id).catch(noop)}
          onDelete={setDeleting}
        />
      )}

      {roots.length > 0 && (
        <section aria-labelledby="ob-other-title" className="space-y-4">
          <h2 id="ob-other-title" className="text-lg font-semibold">
            Other settings
          </h2>
          <ul className="divide-y divide-border rounded-lg border border-border">
            {roots.map((r) => (
              <li key={r.id} className="p-3">
                <AudioStartPicker library={r} />
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm">Previews and converted audio are made again when needed.</p>
            <Button
              variant="outline"
              size="sm"
              className="pointer-coarse:h-11"
              disabled={pending}
              onClick={() =>
                void actions
                  .clearCache()
                  .then(
                    ({ removed: n }) =>
                      toast.success(`Cleared ${n} cached ${n === 1 ? "file" : "files"}`),
                    noop,
                  )
              }
            >
              Clear cached previews and converted audio
            </Button>
          </div>
        </section>
      )}

      <AddLibraryPicker open={adding} onOpenChange={setAdding} title="Add a library" />

      {removing && (
        <RemoveLibraryDialog
          library={removing}
          counts={{ favorites: removing.favorites, names: removing.names }}
          busy={pending}
          onCancel={() => setRemoving(null)}
          onKeep={() => void actions.remove(removing.id, true).then(() => setRemoving(null), noop)}
          onDelete={() =>
            void actions.remove(removing.id, false).then(() => setRemoving(null), noop)
          }
        />
      )}
      {removingAll && (
        <RemoveAllLibrariesDialog
          count={roots.length}
          counts={{
            favorites: roots.reduce((sum, r) => sum + r.favorites, 0),
            names: roots.reduce((sum, r) => sum + r.names, 0),
          }}
          busy={pending}
          onCancel={() => setRemovingAll(false)}
          onKeep={() => void actions.removeAll(true).then(() => setRemovingAll(false), noop)}
          onDelete={() => void actions.removeAll(false).then(() => setRemovingAll(false), noop)}
        />
      )}
      {deleting && (
        <DeleteForGoodDialog
          library={deleting}
          busy={pending}
          onCancel={() => setDeleting(null)}
          onConfirm={() =>
            void actions.deleteForGood(deleting.id).then(() => setDeleting(null), noop)
          }
        />
      )}
    </div>
  );
}
