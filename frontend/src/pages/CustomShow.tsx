import { useEffect, useRef, useState } from "react";
import { QueryError } from "@/components/QueryError";
import { useStarredEpisodes } from "@/hooks/useStarredEpisodes";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { Link, useParams } from "react-router";
import { api, qk } from "@/lib/api";
import { getErrorMessage, httpStatus } from "@/lib/api/client";
import { AddSourceDialog } from "@/components/shows/AddSourceDialog";
import { ReviewAlert } from "@/components/shows/ReviewAlert";
import { ShowHeader } from "@/components/shows/ShowHeader";
import { SourceList } from "@/components/shows/SourceList";
import { ShowSettingsSheet } from "@/components/shows/ShowSettingsSheet";
import { StatStrip } from "@/components/shows/StatStrip";
import { SyncProgress } from "@/components/shows/SyncProgress";
import { useEventSource } from "@/hooks/useEventSource";
import { Skeleton } from "@/components/ui/skeleton";
import { useShowSourceEdit } from "@/hooks/useShowSourceEdit";
import { useShowSourceRemoval } from "@/hooks/useShowSourceRemoval";
import { EditSourceDialog } from "@/components/shows/EditSourceDialog";
import { RemoveSourceDialog } from "@/components/shows/RemoveSourceDialog";
import { DeleteShowDialog } from "@/components/shows/DeleteShowDialog";
import { useShowDeletion } from "@/hooks/useShowDeletion";
import { useShowEpisodeActions } from "@/hooks/useShowEpisodeActions";
import { useShowSettings } from "@/hooks/useShowSettings";
import { useShowMove } from "@/hooks/useShowMove";
import { useShowReorder } from "@/hooks/useShowReorder";
import { ShowEpisodes } from "@/components/shows/ShowEpisodes";
import { useAddShowSources } from "@/hooks/useAddShowSources";
import { useShowEpisodeSelection } from "@/hooks/useShowEpisodeSelection";
import { EpisodeSelectionBar } from "@/components/shows/EpisodeSelectionBar";
import type { SyncSnapshot } from "@/types/shows";

export function CustomShow() {
  const id = Number(useParams().id);
  const qc = useQueryClient();
  const [adding, setAdding] = useState(false);
  const {
    errors: sourceErrors,
    failure,
    forget,
    clearError: clearSourceError,
    add: addSources,
  } = useAddShowSources(id, () => setAdding(false));
  const closeAdd = (open: boolean) => {
    setAdding(open);
    if (!open) forget();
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
  const starred = useStarredEpisodes(episodes.data);
  const listed = starred.all.filter(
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
  const removal = useShowSourceRemoval(id, refresh);
  const deletion = useShowDeletion(id, show.data);

  const rows = useShowEpisodeActions(id);
  const pick = useShowEpisodeSelection(listed);
  const edit = useShowSourceEdit(id, show.data, pick.setMany);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const settings = useShowSettings(id, show.data);
  const move = useShowMove(id, episodes.data, rows.busy);
  const reorder = useShowReorder(id, episodes.data);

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
          onEdit={edit.start}
          onRemove={removal.start}
        />
      ) : (
        <Skeleton className="h-24 w-full" />
      )}
      <EditSourceDialog {...edit.dialog} />
      <RemoveSourceDialog
        key={removal.removing?.id}
        source={removal.removing}
        preview={removal.preview}
        previewFailed={removal.previewFailed}
        onCancel={removal.cancel}
        onConfirm={removal.confirm}
      />

      {starred.error ? (
        <QueryError error={starred.error.error} onRetry={starred.error.retry} />
      ) : (
        <ShowEpisodes
          all={starred.all}
          listed={listed}
          loading={episodes.isLoading || starred.loading}
          syncing={syncing}
          query={query}
          onQuery={setQuery}
          reorder={reorder}
          frozen={starred.pending}
          actions={{
            onDelete: (e) => void rows.remove(e),
            onRedownload: rows.redownload,
            onForget: (e) => void rows.forget(e),
          }}
          moves={move.moves}
          selection={{ selected: pick.selected, onToggle: pick.toggle, onSetMany: pick.setMany }}
        />
      )}

      <EpisodeSelectionBar
        picked={starred.ifKnown(reorder.active ? [] : pick.picked)}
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
          onDelete={() => {
            setSettingsOpen(false);
            deletion.start();
          }}
        />
      )}

      <DeleteShowDialog key={String(deletion.dialog.open)} {...deletion.dialog} />

      <AddSourceDialog
        open={adding}
        onOpenChange={closeAdd}
        busy={addSources.isPending}
        seasonsInUse={data?.season_numbers_in_use ?? []}
        errors={sourceErrors}
        failure={failure}
        onEdit={clearSourceError}
        onProbe={(url) => probe.mutateAsync(url)}
        onListVideos={(url, shorts, live) => listVideos.mutateAsync({ url, shorts, live })}
        onSubmit={(sources) => addSources.mutate(sources)}
      />
    </div>
  );
}
