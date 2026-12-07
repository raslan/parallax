import { useState, useEffect, useMemo, useRef } from "react";
import { Check, Copy, FolderX, Loader2, ScanSearch } from "lucide-react";
import { EmptyState } from "@/components/EmptyState";
import { QueryError } from "@/components/QueryError";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { imageApi, qk } from "@/lib/api";
import { ImageThumbnail } from "@/components/ImageThumbnail";
import { GridSkeleton } from "@/components/Skeletons";
import { getErrorMessage } from "@/lib/api/client";
import type { ImageFile } from "@/types/image";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ImageViewerModal } from "@/components/ImageViewerModal";
import { WorkingState } from "@/components/WorkingState";
import { Slider } from "@/components/ui/slider";
import { formatSize, sumSizeOf } from "@/lib/format";
import { useJobPoll } from "@/hooks/useJobPoll";
import { useLiveFiles } from "@/hooks/useLiveFiles";
import { seedFromGroups, useSeededSelection } from "@/hooks/useSeededSelection";
import { LIVE_QUIET_MS, ignoreLiveStream } from "@/lib/duplicateCriteria";
import { keeperFirst, pickImageKeep } from "@/lib/pickKeep";
import { useConfirm } from "@/hooks/useConfirm";
import { quarantineAsk } from "@/lib/quarantineAsk";
import { useLiveClips } from "@/hooks/useLiveClips";
import { liveClipAsk } from "@/lib/liveClips";
import { PageTitle } from "@/components/PageTitle";
import { FlowGrid } from "@/components/FlowGrid";

function ImageCard({
  img,
  isChecked,
  isSuggested,
  onToggle,
  onView,
}: {
  img: ImageFile;
  isChecked: boolean;
  isSuggested: boolean;
  onToggle: () => void;
  onView: () => void;
}) {
  return (
    <div
      onClick={onView}
      className={`relative cursor-pointer rounded-md overflow-hidden border flex-1 min-w-[140px] max-w-[220px] max-md:max-w-none aspect-square transition-all ${
        isChecked
          ? "border-destructive/50 ring-1 ring-destructive/40"
          : "border-border hover:border-muted-foreground/50"
      }`}
    >
      <ImageThumbnail
        imageId={img.id}
        scannedAt={img.scanned_at}
        alt={img.filename}
        imgClassName="object-cover"
      />

      {/* Checkbox top-left */}
      <div
        onClick={(e) => {
          e.stopPropagation();
          onToggle();
        }}
        // Further in on touch, so the card's clipped edge does not cut the hit area.
        className={`touch-target pointer-coarse:top-3 pointer-coarse:left-3 absolute top-1.5 left-1.5 h-5 w-5 rounded border-2 flex items-center justify-center cursor-pointer transition-colors z-10 ${
          isChecked
            ? "bg-destructive border-destructive"
            : "bg-background/80 border-muted-foreground hover:border-foreground"
        }`}
      >
        {isChecked && <Check className="h-3 w-3 text-white" />}
      </div>

      {/* Suggested keep badge top-right */}
      {isSuggested && (
        <div className="absolute top-1.5 right-1.5 bg-primary/90 text-primary-foreground text-3xs font-semibold px-1.5 py-0.5 rounded z-10">
          KEEP
        </div>
      )}

      {/* Filename + size overlay bottom */}
      <div className="absolute bottom-0 inset-x-0 bg-black/60 px-1.5 py-1">
        <p className="truncate text-3xs text-white leading-tight">{img.filename}</p>
        <p className="text-3xs text-white/60">{formatSize(img.size)}</p>
      </div>
    </div>
  );
}

function ClusterCard({
  images,
  suggestedKeepId,
  deleteIds,
  onToggle,
  onView,
}: {
  images: ImageFile[];
  suggestedKeepId: number | null;
  deleteIds: Set<number>;
  onToggle: (id: number) => void;
  onView: (img: ImageFile) => void;
}) {
  const checkedCount = images.filter((img) => deleteIds.has(img.id)).length;
  return (
    <Card>
      <CardHeader className="pb-2 pt-4 px-4">
        <CardTitle className="text-sm font-normal text-muted-foreground">
          {images.length} copies
          {checkedCount > 0 && (
            <span className="ml-2 text-destructive">{checkedCount} selected for quarantine</span>
          )}
        </CardTitle>
      </CardHeader>
      <CardContent className="px-4 pb-4">
        {/* A grid on a phone, so a copy alone on the last line is no larger than the others. */}
        <div className="flex flex-wrap gap-3 max-md:grid max-md:grid-cols-[repeat(auto-fill,minmax(140px,1fr))]">
          {images.map((img) => (
            <ImageCard
              key={img.id}
              img={img}
              isChecked={deleteIds.has(img.id)}
              isSuggested={img.id === suggestedKeepId && !deleteIds.has(img.id)}
              onToggle={() => onToggle(img.id)}
              onView={() => onView(img)}
            />
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

export function ImageDuplicates({ libraryId }: { libraryId?: number } = {}) {
  const queryClient = useQueryClient();
  const confirm = useConfirm();
  const [quarantining, setQuarantining] = useState(false);
  const [viewingImg, setViewingImg] = useState<ImageFile | null>(null);
  const [threshold, setThreshold] = useState(10);
  const [appliedThreshold, setAppliedThreshold] = useState(10);
  const [resultsStale, setResultsStale] = useState(false);
  // The pHash extraction writes image rows, and the live stream reports those a tick or two
  // after the job says it is done — they are not changes from outside, so the stream is
  // ignored until then (see `ignoreLiveStream`). Only read inside callbacks, never in render.
  const quietUntil = useRef(0);

  const similarityPct = Math.round((1 - threshold / 64) * 100);

  const {
    data,
    isLoading: loading,
    error: loadError,
    refetch,
  } = useQuery({
    queryKey: qk.imageDuplicates(libraryId ?? -1, { threshold: appliedThreshold }),
    queryFn: async () => {
      const [clusterData, imageData] = await Promise.all([
        imageApi.duplicates(libraryId, appliedThreshold),
        imageApi.listImages({ library_id: libraryId }),
      ]);
      return { clusters: clusterData, images: imageData };
    },
    // "Find Duplicates" is an explicit rescan request — re-selecting a
    // previously-used threshold must hit the network, not serve a cached cluster.
    staleTime: 0,
  });

  const clusters = useMemo(() => data?.clusters ?? [], [data]);
  // Keyed on every grouped image, so ticking a copy never changes the lookup.
  const { clips: liveClips, ready: liveReady } = useLiveClips(clusters.flat());
  const allImages = useMemo(
    () => new Map<number, ImageFile>((data?.images ?? []).map((img) => [img.id, img])),
    [data],
  );

  const rawClusterImages = useMemo(
    () => clusters.map((ids) => ids.map((id) => allImages.get(id)).filter(Boolean) as ImageFile[]),
    [clusters, allImages],
  );

  // Suggested keep per cluster (null for an empty one).
  const keepIds = useMemo(
    () => rawClusterImages.map((imgs) => (imgs.length ? pickImageKeep(imgs) : null)),
    [rawClusterImages],
  );

  // The suggested keeper is listed first in its cluster; the others keep their order.
  const clusterImages = useMemo(
    () => rawClusterImages.map((imgs, i) => keeperFirst(imgs, keepIds[i] ?? -1)),
    [rawClusterImages, keepIds],
  );

  // The quarantine selection follows the clusters: every copy except the
  // suggested keep. Ticks the user made by hand survive a refetch.
  const { seed, visible } = useMemo(
    () =>
      seedFromGroups(
        clusterImages.flatMap((files, i) => {
          const keep_id = keepIds[i];
          return keep_id != null ? [{ files, keep_id }] : [];
        }),
      ),
    [clusterImages, keepIds],
  );
  const { selected: deleteIds, toggle: toggleDelete } = useSeededSelection(seed, visible);

  // A fresh scan clears the "results may be out of date" banner.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (data) setResultsStale(false);
  }, [data]);

  const showResults = () => {
    if (threshold === appliedThreshold) refetch();
    else setAppliedThreshold(threshold);
  };

  // pHash is filled in at scan time, so images the filesystem watcher added
  // (metadata + thumbnail only) have none and are invisible to clustering.
  // Mirror video's find-duplicates: kick a scoped extraction job for the
  // missing ones, then show results. missing === 0 → job finishes instantly.
  const {
    status: jobStatus,
    progress: jobProgress,
    start,
  } = useJobPoll({
    onTerminal: (job) => {
      quietUntil.current = Date.now() + LIVE_QUIET_MS;
      if (job.status === "completed") showResults();
      else if (job.status === "failed" && job.error) toast.error(job.error);
    },
  });
  const extracting = jobStatus === "pending" || jobStatus === "running";

  useLiveFiles("image", libraryId ?? null, () => {
    if (ignoreLiveStream(extracting, quietUntil.current, Date.now())) return;
    setResultsStale(true);
  });

  const handleFind = async () => {
    try {
      const { job_id, missing } = await imageApi.extractPhash(libraryId);
      if (missing > 0) start(job_id);
      else showResults();
    } catch (e) {
      toast.error(getErrorMessage(e));
    }
  };

  const handleQuarantine = async () => {
    if (!deleteIds.size) return;
    const bytes = sumSizeOf([...allImages.values()], deleteIds);
    const note = liveClipAsk([...deleteIds], liveClips, liveReady);
    if (!(await confirm(quarantineAsk(deleteIds.size, bytes, note)))) return;
    setQuarantining(true);
    try {
      await imageApi.quarantineBulk([...deleteIds]);
      await queryClient.invalidateQueries({
        queryKey: qk.imageDuplicates(libraryId ?? -1),
      });
    } finally {
      setQuarantining(false);
    }
  };

  return (
    <div className="p-4 md:p-8 space-y-6">
      {/* On a phone the button takes its own line, so the text keeps the width. */}
      <div className="flex items-start justify-between gap-4 max-sm:flex-wrap">
        <div>
          <PageTitle>Image Duplicates</PageTitle>
          <p className="text-sm text-muted-foreground mt-1">
            Check images to quarantine, uncheck to keep. Click any image to preview.
          </p>
        </div>
        {!loading && clusters.length > 0 && (
          <Button
            variant="destructive"
            disabled={deleteIds.size === 0 || quarantining}
            onClick={handleQuarantine}
            // Not stretched on a phone: a destructive button gets no wider a target than it needs.
            className="ml-auto shrink-0 pointer-coarse:h-11"
          >
            <FolderX className="h-4 w-4 mr-2" />
            {quarantining ? "Quarantining…" : `Quarantine ${deleteIds.size} Selected`}
          </Button>
        )}
      </div>

      {/* Criteria card */}
      <Card>
        <CardContent className="px-4 py-4">
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex items-center gap-2 max-sm:w-full">
              <span className="text-xs text-muted-foreground whitespace-nowrap">
                Min similarity
              </span>
              <Slider
                min={0}
                max={100}
                step={1}
                value={[similarityPct]}
                onValueChange={([v]) =>
                  setThreshold(Math.round((1 - (v ?? similarityPct) / 100) * 64))
                }
                className="touch-target w-32 max-sm:flex-1"
              />
              <span className="text-xs font-mono tabular-nums w-8">{similarityPct}%</span>
            </div>
            <Button
              size="sm"
              onClick={handleFind}
              disabled={loading || extracting}
              className="max-sm:w-full pointer-coarse:h-11"
            >
              {extracting ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Extracting…
                </>
              ) : (
                <>
                  <ScanSearch className="h-3.5 w-3.5" />
                  Find Duplicates
                </>
              )}
            </Button>
          </div>
        </CardContent>
      </Card>

      {extracting && (
        <WorkingState
          title="Finding duplicates"
          message="Extracting perceptual hashes…"
          progress={jobProgress}
        />
      )}

      {!extracting && loading && <GridSkeleton count={8} minColumnWidth={260} />}

      {!extracting && !loading && loadError && (
        <QueryError error={loadError} onRetry={() => void refetch()} />
      )}

      {!extracting && !loading && !loadError && clusters.length === 0 && (
        <EmptyState
          icon={Copy}
          title="No duplicates found"
          description="Click Find Duplicates to extract perceptual hashes for any new images and compare them."
        />
      )}

      {clusters.length > 0 && resultsStale && (
        <div className="flex items-center justify-between gap-x-3 gap-y-2 max-sm:flex-wrap rounded-md border border-amber-500/30 bg-amber-500/5 px-4 py-2 text-sm">
          <span className="text-amber-400">
            Images changed since this scan ran — results may be out of date.
          </span>
          <Button
            size="sm"
            variant="outline"
            onClick={handleFind}
            className="ml-auto shrink-0 pointer-coarse:h-11"
          >
            Refresh
          </Button>
        </div>
      )}

      {!loading && clusters.length > 0 && (
        <>
          <div className="flex items-center justify-between rounded-lg border border-border bg-card px-4 py-3">
            <p className="text-sm">
              <span className="font-semibold tabular-nums font-mono">{clusters.length}</span>{" "}
              duplicate group{clusters.length !== 1 ? "s" : ""} found
              {deleteIds.size > 0 && (
                <span className="text-muted-foreground ml-2">
                  ·{" "}
                  <span className="font-mono font-semibold text-foreground">{deleteIds.size}</span>{" "}
                  selected for quarantine
                </span>
              )}
            </p>
          </div>

          {/* Only the outer list is virtualised, as on Duplicates. */}
          <FlowGrid
            mode="list"
            dynamicHeight
            items={clusters}
            getKey={(ids) => ids[0]!}
            itemHeight={220}
            // A list adds no gap between its rows, so each card but the last brings its own.
            renderItem={(_, i) => (
              <div className={i < clusters.length - 1 ? "pb-4" : undefined}>
                <ClusterCard
                  images={clusterImages[i] ?? []}
                  suggestedKeepId={keepIds[i] ?? null}
                  deleteIds={deleteIds}
                  onToggle={toggleDelete}
                  onView={setViewingImg}
                />
              </div>
            )}
          />
        </>
      )}

      {viewingImg && <ImageViewerModal img={viewingImg} onClose={() => setViewingImg(null)} />}
    </div>
  );
}
