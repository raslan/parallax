import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAutoAnimate } from "@formkit/auto-animate/react";
import { Plus, RefreshCw, Tv } from "lucide-react";
import { api, qk } from "@/lib/api";
import { DirPicker } from "@/components/DirPicker";
import { EmptyState } from "@/components/EmptyState";
import { PageTitle } from "@/components/PageTitle";
import { ToolbarSearch } from "@/components/DataToolbar";
import { NewShowDialog } from "@/components/shows/NewShowDialog";
import { ShowCard } from "@/components/shows/ShowCard";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { NewShowValues } from "@/lib/schemas/shows";

export function CustomShows() {
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [creating, setCreating] = useState(false);
  const [picking, setPicking] = useState(false);
  const [listRef] = useAutoAnimate<HTMLDivElement>();

  const shows = useQuery({
    queryKey: qk.shows(),
    queryFn: () => api.listShows(),
    refetchInterval: (q) => (q.state.data?.some((s) => s.syncing) ? 2000 : false),
  });
  const settings = useQuery({
    queryKey: qk.showsSettings(),
    queryFn: () => api.getShowsSettings(),
  });
  const baseDir = settings.data?.base_dir ?? "";

  const saveBase = useMutation({
    mutationFn: (path: string) => api.putShowsSettings({ base_dir: path }),
    onSuccess: (data) => qc.setQueryData(qk.showsSettings(), data),
  });
  const create = useMutation({
    mutationFn: (values: NewShowValues) =>
      api.createShow({ name: values.name, ...(values.folder ? { folder: values.folder } : {}) }),
    onSuccess: () => {
      setCreating(false);
      void qc.invalidateQueries({ queryKey: qk.shows() });
    },
  });

  const syncAll = useMutation({
    mutationFn: () => api.syncAllShows(),
    onSettled: () => void qc.invalidateQueries({ queryKey: qk.shows() }),
  });

  const all = shows.data ?? [];
  const needle = search.trim().toLowerCase();
  const visible = needle ? all.filter((s) => s.name.toLowerCase().includes(needle)) : all;

  const newButton = (
    <Button onClick={() => setCreating(true)} className="pointer-coarse:h-11">
      <Plus className="mr-2 h-4 w-4" />
      New show
    </Button>
  );

  return (
    <div className="space-y-6 p-4 md:p-8">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <PageTitle>Custom Shows</PageTitle>
          <p className="mt-1 text-sm text-muted-foreground">
            Build shows from channels and playlists.
          </p>
        </div>
        {all.length > 0 && (
          <div className="flex gap-2 max-sm:w-full [&>button]:max-sm:flex-1">
            <Button
              variant="outline"
              onClick={() => syncAll.mutate()}
              disabled={syncAll.isPending}
              className="pointer-coarse:h-11"
            >
              <RefreshCw className="mr-2 h-4 w-4" />
              Sync all
            </Button>
            {newButton}
          </div>
        )}
      </div>

      <div className="space-y-3 rounded-md border border-border bg-px-surface p-3">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-medium uppercase tracking-widest text-muted-foreground">
              Base folder
            </p>
            <p className="break-all font-mono text-sm">{baseDir || " "}</p>
          </div>
          <Button
            variant="outline"
            size="sm"
            className="shrink-0 pointer-coarse:h-11"
            onClick={() => setPicking((v) => !v)}
          >
            Change
          </Button>
        </div>
        {picking && (
          <div className="rounded border border-border/50 bg-background p-3">
            <DirPicker
              initialPath={baseDir || "/"}
              onSelect={(p) => {
                saveBase.mutate(p);
                setPicking(false);
              }}
              onClose={() => setPicking(false)}
            />
          </div>
        )}
      </div>

      {shows.isLoading ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="aspect-2/3 w-full" />
          ))}
        </div>
      ) : all.length === 0 ? (
        <EmptyState
          icon={Tv}
          title="No shows yet"
          description="A show collects the videos of the channels and playlists you add to it."
          action={newButton}
        />
      ) : (
        <>
          <ToolbarSearch
            value={search}
            onChange={setSearch}
            placeholder="Search shows…"
            className="w-full sm:w-64"
          />
          <div
            ref={listRef}
            className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4"
          >
            {visible.map((show) => (
              <ShowCard key={show.id} show={show} />
            ))}
          </div>
          {visible.length === 0 && (
            <p className="text-sm text-muted-foreground">No show matches that search.</p>
          )}
        </>
      )}

      <NewShowDialog
        open={creating}
        onOpenChange={setCreating}
        baseDir={baseDir}
        busy={create.isPending}
        onSubmit={(values) => create.mutate(values)}
      />
    </div>
  );
}
