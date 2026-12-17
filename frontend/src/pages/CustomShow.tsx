import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { Link, useParams } from "react-router";
import { api, qk } from "@/lib/api";
import { getErrorMessage, httpStatus } from "@/lib/api/client";
import { PageTitle } from "@/components/PageTitle";
import { AddSourceDialog } from "@/components/shows/AddSourceDialog";
import { SourceList } from "@/components/shows/SourceList";
import { Skeleton } from "@/components/ui/skeleton";
import { useConfirm } from "@/hooks/useConfirm";
import type { NewSourcePayload, ShowSource } from "@/types/shows";

export function CustomShow() {
  const id = Number(useParams().id);
  const qc = useQueryClient();
  const confirm = useConfirm();
  const [adding, setAdding] = useState(false);
  const [saved, setSaved] = useState<string[]>([]);
  const closeAdd = (open: boolean) => {
    setAdding(open);
    if (!open) setSaved([]);
  };

  const show = useQuery({
    queryKey: qk.show(id),
    queryFn: () => api.getShow(id),
    enabled: Number.isInteger(id),
  });

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: qk.shows() });
  };

  const probe = useMutation({
    mutationFn: (url: string) => api.probeShowUrl(url),
    meta: { skipErrorToast: true },
  });
  const listVideos = useMutation({
    mutationFn: (v: { url: string; shorts: boolean; live: boolean }) =>
      api.listShowVideos(v.url, v.shorts, v.live),
    meta: { skipErrorToast: true },
  });
  const addSources = useMutation({
    mutationFn: async (sources: NewSourcePayload[]) => {
      for (const s of sources.filter((p) => !saved.includes(p.url))) {
        await api.addShowSource(id, s);
        setSaved((urls) => [...urls, s.url]);
      }
    },
    onSuccess: () => closeAdd(false),
    onSettled: refresh,
  });
  const remove = useMutation({
    mutationFn: (sourceId: number) => api.deleteShowSource(id, sourceId),
    onSettled: refresh,
  });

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
          <div className="min-w-0">
            <PageTitle>
              <span className="break-words">{data.name}</span>
            </PageTitle>
            <p className="mt-1 text-sm text-muted-foreground">
              Episodes are filed into season folders as new videos appear.
            </p>
            <p className="mt-1 break-all font-mono text-xs text-muted-foreground">{data.folder}</p>
          </div>
        ) : (
          <Skeleton className="h-16 w-full max-w-md" />
        )}
      </div>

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
        <p className="text-xs font-medium uppercase tracking-widest text-muted-foreground">
          Episodes
        </p>
        <p className="rounded-md border border-dashed border-border bg-px-surface p-4 text-sm text-muted-foreground">
          No episodes yet.
        </p>
      </section>

      <AddSourceDialog
        open={adding}
        onOpenChange={closeAdd}
        busy={addSources.isPending}
        usedSeasons={(data?.sources ?? [])
          .filter((s) => s.season_rule === "fixed" && !saved.includes(s.url))
          .map((s) => s.season_number)}
        onProbe={(url) => probe.mutateAsync(url)}
        onListVideos={(url, shorts, live) => listVideos.mutateAsync({ url, shorts, live })}
        onSubmit={(sources) => addSources.mutate(sources)}
      />
    </div>
  );
}
