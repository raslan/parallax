import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { FolderOpen, Plus, Trash2 } from "lucide-react";
import { EmptyState } from "@/components/EmptyState";
import { QueryError } from "@/components/QueryError";
import { Button } from "@/components/ui/button";
import { GridSkeleton } from "@/components/Skeletons";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { api, qk } from "@/lib/api";
import type { Job } from "@/types/job";
import { RelativeTime } from "@/components/RelativeTime";
import { TapHint } from "@/components/TapHint";
import { DeleteLibraryDialog } from "./DeleteLibraryDialog";
import { DeleteAllLibrariesDialog } from "./DeleteAllLibrariesDialog";
import type { LibraryBase, LibraryKind } from "./types";
import { PageTitle } from "@/components/PageTitle";

/**
 * Shared list page behind both `/` (video libraries) and `/images` (image
 * libraries). Everything that differs comes in through `kind` — see
 * `./types.ts` and the two `pages/*.tsx` config objects.
 */
export function LibraryManagerPage<T extends LibraryBase>({ kind }: { kind: LibraryKind<T> }) {
  const queryClient = useQueryClient();
  const [deletingLib, setDeletingLib] = useState<T | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [deleteAllOpen, setDeleteAllOpen] = useState(false);

  // Poll the job list only while something is actually running; an idle
  // library page shouldn't hammer two endpoints every 5s forever.
  const { data: jobs = [] } = useQuery<Job[]>({
    queryKey: qk.jobs(),
    queryFn: () => api.getJobs(100),
    refetchInterval: (q) =>
      (q.state.data ?? []).some((j) => j.status === "pending" || j.status === "running")
        ? 5000
        : false,
  });

  const scanningIds = useMemo(() => {
    const active = jobs.filter((j) => j.status === "pending" || j.status === "running");
    return new Set(
      active
        .filter((j) => j.type === kind.jobType && j.library_id != null)
        .map((j) => j.library_id!),
    );
  }, [jobs, kind.jobType]);

  const {
    data: libraries = [],
    isLoading: loading,
    error: listError,
    refetch: refetchLibraries,
  } = useQuery<T[]>({
    queryKey: kind.listKey(),
    queryFn: () => kind.list(),
    refetchInterval: scanningIds.size > 0 ? 5000 : false,
  });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: kind.listKey() });
    void queryClient.invalidateQueries({ queryKey: qk.jobs() });
  };

  const { ScanControl, AddDialog } = kind;
  const EmptyIcon = kind.emptyIcon;

  return (
    <div className="p-4 md:p-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <PageTitle>{kind.title}</PageTitle>
          <p className="text-sm text-muted-foreground mt-1">{kind.subtitle(libraries)}</p>
        </div>
        {/* On a phone the two take their own line and share its width. */}
        <div className="flex gap-2 max-sm:w-full max-sm:*:flex-1 pointer-coarse:*:h-11">
          {libraries.length > 0 && (
            <Button variant="outline" onClick={() => setDeleteAllOpen(true)}>
              <Trash2 className="h-4 w-4 mr-2" />
              Delete all
            </Button>
          )}
          <Button onClick={() => setDialogOpen(true)}>
            <Plus className="h-4 w-4 mr-2" />
            Add Library
          </Button>
        </div>
      </div>

      <DeleteLibraryDialog
        kind={kind}
        lib={deletingLib}
        onClose={() => setDeletingLib(null)}
        onDeleted={refresh}
      />
      <DeleteAllLibrariesDialog
        kind={kind}
        open={deleteAllOpen}
        onClose={() => setDeleteAllOpen(false)}
        libraries={libraries}
        onDeleted={refresh}
      />
      <AddDialog open={dialogOpen} onOpenChange={setDialogOpen} onCreated={refresh} />

      {loading ? (
        <GridSkeleton count={3} minColumnWidth={320} />
      ) : listError ? (
        <QueryError error={listError} onRetry={() => void refetchLibraries()} />
      ) : libraries.length === 0 ? (
        <EmptyState
          icon={EmptyIcon}
          title={kind.emptyTitle}
          description={kind.emptyBody}
          action={<Button onClick={() => setDialogOpen(true)}>Add library</Button>}
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {libraries.map((lib) => {
            const count = kind.getCount(lib);
            return (
              <Card key={lib.id}>
                <CardHeader className="pb-2">
                  <div className="flex items-start justify-between gap-2 pointer-coarse:items-center">
                    <CardTitle className="min-w-0 text-base leading-tight wrap-anywhere">
                      {lib.name}
                    </CardTitle>
                    <div className="flex gap-1 shrink-0 items-center relative pointer-coarse:*:size-11">
                      <ScanControl
                        libraryId={lib.id}
                        scanning={scanningIds.has(lib.id)}
                        onScanned={refresh}
                      />
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-7 w-7 text-destructive hover:text-destructive"
                        onClick={() => setDeletingLib(lib)}
                        title="Delete library"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <FolderOpen className="h-3.5 w-3.5 shrink-0" />
                    <TapHint content={lib.path}>
                      <span className="min-w-0 truncate font-mono" title={lib.path}>
                        {lib.path}
                      </span>
                    </TapHint>
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {count > 0 ? (
                      <>
                        <span className="font-mono">{count.toLocaleString()}</span> {kind.countNoun}
                      </>
                    ) : (
                      `No ${kind.countNoun} indexed`
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {kind.isScanned(lib) ? (
                      <>
                        Last scanned: <RelativeTime iso={lib.last_scanned_at} />
                      </>
                    ) : (
                      kind.notScannedHint
                    )}
                  </p>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
