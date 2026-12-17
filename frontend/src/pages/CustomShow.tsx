import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { Link, useParams } from "react-router";
import { api, qk } from "@/lib/api";
import { getErrorMessage, httpStatus } from "@/lib/api/client";
import { ToolbarSearch } from "@/components/DataToolbar";
import { AddSourceDialog } from "@/components/shows/AddSourceDialog";
import { EpisodeTable } from "@/components/shows/EpisodeTable";
import { ReviewAlert } from "@/components/shows/ReviewAlert";
import { ShowHeader } from "@/components/shows/ShowHeader";
import { SourceList } from "@/components/shows/SourceList";
import { ShowSettingsSheet } from "@/components/shows/ShowSettingsSheet";
import { StatStrip } from "@/components/shows/StatStrip";
import { SyncProgress } from "@/components/shows/SyncProgress";
import { useEventSource } from "@/hooks/useEventSource";
import { Skeleton } from "@/components/ui/skeleton";
import { useConfirm } from "@/hooks/useConfirm";
import { useShowEpisodeActions } from "@/hooks/useShowEpisodeActions";
import { useShowSettings } from "@/hooks/useShowSettings";
import { useShowMove } from "@/hooks/useShowMove";
import { useAddShowSources } from "@/hooks/useAddShowSources";
import { useShowEpisodeSelection } from "@/hooks/useShowEpisodeSelection";
import { EpisodeSelectionBar } from "@/components/shows/EpisodeSelectionBar";
import type { ShowSource, SyncSnapshot } from "@/types/shows";

export function CustomShow() {
  const id = Number(useParams().id);
  const qc = useQueryClient();
  const confirm = useConfirm();
  const [adding, setAdding] = useState(false);
  const { saved, forgetSaved, add: addSources } = useAddShowSources(id, () => setAdding(false));
  const closeAdd = (open: boolean) => {
    setAdding(open);
    if (!open) forgetSaved();
  };

  const show = useQuery({
    queryKey: qk.show(id),
    queryFn: () => api.getShow(id),
    enabled: Number.isInteger(id),
  });

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: qk.shows() });
  };

  const [snapshot, setSnapshot] = useState<SyncSnapshot | null>(null);
  const [query, setQuery] = useState("");
  const [started, setStarted] = useState(false);
  const wasActive = useRef(false);
  const staleError = useRef<string | null>(null);
  useEventSource<SyncSnapshot>(Number.isInteger(id) ? api.showSyncStreamUrl(id) : null, (snap) => {
    setSnapshot(snap);
    if (snap.active || (snap.error && snap.error !== staleError.current)) setStarted(false);
    if (wasActive.current && !snap.active) refresh();
    wasActive.current = snap.active;
  });
  useEffect(() => {
    if (!started) return;
    const timer = setTimeout(() => setStarted(false), 5000);
    return () => clearTimeout(timer);
  }, [started]);
  const episodes = useQuery({
    queryKey: qk.showEpisodes(id),
    queryFn: () => api.listShowEpisodes(id),
    enabled: Number.isInteger(id),
  });
  const sync = useMutation({
    mutationFn: () => api.syncShow(id),
    onSuccess: () => {
      staleError.current = snapshot?.error ?? null;
      setStarted(true);
      void qc.invalidateQueries({ queryKey: qk.show(id) });
    },
  });
  const cancel = useMutation({ mutationFn: () => api.cancelShowSync(id) });
  const syncing = started || (snapshot?.active ?? show.data?.syncing ?? false);
  const listed = (episodes.data ?? []).filter(
    (e) => e.state !== "held" && e.state !== "rejected" && e.state !== "skipped",
  );

  const probe = useMutation({
    mutationFn: (url: string) => api.probeShowUrl(url),
    meta: { skipErrorToast: true },
  });
  const listVideos = useMutation({
    mutationFn: (v: { url: string; shorts: boolean; live: boolean }) =>
      api.listShowVideos(v.url, v.shorts, v.live),
    meta: { skipErrorToast: true },
  });
  const remove = useMutation({
    mutationFn: (sourceId: number) => api.deleteShowSource(id, sourceId),
    onSettled: refresh,
  });

  const rows = useShowEpisodeActions(id);
  const pick = useShowEpisodeSelection(listed);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const settings = useShowSettings(id, show.data);
  const move = useShowMove(id, episodes.data, rows.busy);

  const removeSource = async (source: ShowSource) => {
    const ok = await confirm({
      title: "Remove this source?",
      description: `${source.title} stops feeding this show. Videos already in the show stay.`,
      confirmText: "Remove",
      destructive: true,
    });
    if (ok) remove.mutate(source.id);
  };

  const data = show.data;
  const back = (
    <Link
      to="/custom-shows"
      className="inline-flex items-center gap-1.5 text-xs text-muted-foreground transition-colors hover:text-foreground pointer-coarse:min-h-11"
    >
      <ArrowLeft className="h-3.5 w-3.5" />
      Custom Shows
    </Link>
  );

  if (show.isError) {
    return (
      <div className="space-y-4 p-4 md:p-8">
        {back}
        <p className="text-sm text-muted-foreground">
          {httpStatus(show.error) === 404
            ? "This show no longer exists."
            : getErrorMessage(show.error, "The show could not be loaded.")}
        </p>
      </div>
    );
  }

  return (
    <div className="min-w-0 space-y-6 p-4 md:p-8">
      <div className="min-w-0 space-y-2">
        {back}
        {data ? (
          <ShowHeader
            show={data}
            syncing={syncing}
            syncDisabled={syncing || sync.isPending}
            onSync={() => sync.mutate()}
            onSettings={() => setSettingsOpen(true)}
          />
        ) : (
          <Skeleton className="h-16 w-full max-w-md" />
        )}
      </div>

      <SyncProgress snapshot={snapshot} onCancel={() => cancel.mutate()} />

      <ReviewAlert showId={id} show={data} />

      {data && <StatStrip show={data} />}

      {data ? (
        <SourceList
          sources={data.sources}
          onAdd={() => setAdding(true)}
          onRemove={(s) => void removeSource(s)}
        />
      ) : (
        <Skeleton className="h-24 w-full" />
      )}

      <section aria-label="Episodes" className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-medium uppercase tracking-widest text-muted-foreground">
            Episodes
          </p>
          {listed.length > 0 && (
            <ToolbarSearch
              value={query}
              onChange={setQuery}
              placeholder="Search episodes…"
              className="w-full sm:w-64"
            />
          )}
        </div>
        {episodes.isLoading ? (
          <Skeleton className="h-24 w-full" />
        ) : listed.length === 0 ? (
          <p className="rounded-md border border-dashed border-border bg-px-surface p-4 text-sm text-muted-foreground">
            No episodes yet.
          </p>
        ) : (
          <EpisodeTable
            episodes={listed}
            query={query}
            onDelete={(e) => void rows.remove(e)}
            onRedownload={rows.redownload}
            onForget={(e) => void rows.forget(e)}
            moves={move.moves}
            selection={{ selected: pick.selected, onToggle: pick.toggle, onSetMany: pick.setMany }}
          />
        )}
      </section>

      <EpisodeSelectionBar
        picked={pick.picked}
        forgettable={pick.forgettable}
        deletable={pick.deletable}
        fetchable={pick.fetchable}
        movable={pick.movable}
        seasons={move.seasons}
        onMove={move.moveRows}
        onClear={pick.clear}
        onForget={rows.forgetMany}
        onDelete={rows.removeMany}
        onRedownload={rows.redownloadMany}
        busy={move.busy}
      />

      {data && (
        <ShowSettingsSheet
          open={settingsOpen}
          onOpenChange={setSettingsOpen}
          showName={data.name}
          form={settings.form}
          impersonateTargets={settings.impersonateTargets}
        />
      )}

      <AddSourceDialog
        open={adding}
        onOpenChange={closeAdd}
        busy={addSources.isPending}
        usedSeasons={(data?.sources ?? [])
          .filter((s) => s.season_rule === "fixed")
          .map((s) => s.season_number)}
        saved={saved}
        onProbe={(url) => probe.mutateAsync(url)}
        onListVideos={(url, shorts, live) => listVideos.mutateAsync({ url, shorts, live })}
        onSubmit={(sources, titles) => addSources.mutate({ sources, titles })}
      />
    </div>
  );
}
