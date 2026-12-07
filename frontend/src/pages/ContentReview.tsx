import { useEffect, useMemo, useRef, useState } from "react";
import { FolderX } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { imageApi, qk } from "@/lib/api";
import { ImageThumbnail } from "@/components/ImageThumbnail";
import { getErrorMessage } from "@/lib/api/client";
import type { ImageFile } from "@/types/image";
import { Button } from "@/components/ui/button";
import { ImageViewerModal } from "@/components/ImageViewerModal";
import { WorkingState } from "@/components/WorkingState";
import { useJobPoll } from "@/hooks/useJobPoll";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { useSelection, useSelectionOrder } from "@/hooks/useSelection";
import { useQueryBuilder } from "@/hooks/useQueryBuilder";
import { QueryBuilder } from "@/components/QueryBuilder";
import { contentReviewFields } from "@/lib/contentReviewFields";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { PageTitle } from "@/components/PageTitle";
import { SelectAllNone } from "@/components/SelectAllNone";
import { useConfirm } from "@/hooks/useConfirm";
import { sumSizeOf } from "@/lib/format";
import { quarantineAsk } from "@/lib/quarantineAsk";
import { useLiveClips } from "@/hooks/useLiveClips";
import { liveClipAsk } from "@/lib/liveClips";
import { FlowGrid } from "@/components/FlowGrid";
import { useBreakpointColumns } from "@/hooks/useBreakpointColumns";

const detectionName = (label: string) => label.replace(/_/g, " ").toLowerCase();

function ImageGrid({
  images,
  selectedIds,
  onToggle,
  onOpen,
}: {
  images: ImageFile[];
  selectedIds: Set<number>;
  onToggle: (id: number) => void;
  onOpen: (img: ImageFile) => void;
}) {
  const columns = useBreakpointColumns(3, 4, 5, 6);
  return (
    <FlowGrid
      mode="grid"
      items={images}
      getKey={(img) => img.id}
      columns={columns}
      gap={8}
      itemHeight={140}
      itemAspectRatio={1}
      renderItem={(img) => (
        <div
          onClick={() => onOpen(img)}
          className={`relative cursor-pointer rounded-md overflow-hidden border aspect-square ${
            selectedIds.has(img.id) ? "ring-2 ring-primary border-primary" : "border-border"
          }`}
        >
          <ImageThumbnail
            imageId={img.id}
            scannedAt={img.scanned_at}
            alt={img.filename}
            imgClassName="object-cover"
          />
          <div
            onClick={(e) => {
              e.stopPropagation();
              onToggle(img.id);
            }}
            // Further in on touch, so the tile's clipped edge does not cut the hit area.
            className={`touch-target pointer-coarse:top-3 pointer-coarse:left-3 absolute top-1.5 left-1.5 h-5 w-5 rounded border-2 flex items-center justify-center cursor-pointer ${
              selectedIds.has(img.id)
                ? "bg-primary border-primary"
                : "bg-background/80 border-muted-foreground"
            }`}
          >
            {selectedIds.has(img.id) && (
              <span className="text-3xs text-primary-foreground font-bold">✓</span>
            )}
          </div>
          {img.detections.length > 0 && (
            <TooltipProvider delayDuration={200}>
              <Tooltip>
                <TooltipTrigger asChild>
                  <div className="absolute top-1 right-1 rounded bg-destructive/90 px-1 py-0.5 text-3xs text-white cursor-default">
                    {img.detections.length}
                  </div>
                </TooltipTrigger>
                <TooltipContent side="left" className="max-w-[220px]">
                  <div className="space-y-0.5">
                    {img.detections.map((d) => (
                      <div key={d.id} className="flex justify-between gap-3">
                        <span className="text-muted-foreground truncate">
                          {detectionName(d.label)}
                        </span>
                        <span className="font-mono tabular-nums shrink-0">
                          {(d.confidence * 100).toFixed(0)}%
                        </span>
                      </div>
                    ))}
                  </div>
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
          )}
        </div>
      )}
    />
  );
}

export function ContentReview() {
  const queryClient = useQueryClient();
  const { clauses, fieldsByKey, addClause, removeClause, updateClause, evaluate } =
    useQueryBuilder(contentReviewFields);
  const {
    selected: selectedIds,
    toggle: toggleId,
    selectAll,
    selectNone,
    setOrder,
  } = useSelection();
  const [quarantining, setQuarantining] = useState(false);
  const confirm = useConfirm();
  const hoverless = useMediaQuery("(hover: none)");
  const [viewingImg, setViewingImg] = useState<ImageFile | null>(null);
  const [error, setError] = useState<string | null>(null);

  const {
    data: allImages = null,
    isLoading: loading,
    error: fetchError,
  } = useQuery({
    queryKey: qk.images({ contentReview: true }),
    queryFn: () => imageApi.listImages({}),
  });
  const displayError =
    error ??
    (fetchError
      ? fetchError instanceof Error
        ? fetchError.message
        : "Failed to load images"
      : null);

  const allResults = useMemo(
    () => (allImages ? allImages.filter((img) => evaluate(img)) : []),
    [allImages, evaluate],
  );
  const orderedIds = useMemo(() => allResults.map((i) => i.id), [allResults]);
  useSelectionOrder(setOrder, orderedIds);
  // Keyed on every loaded image, as on the Images page, so a filter never changes the lookup.
  const { clips: liveClips, ready: liveReady } = useLiveClips((allImages ?? []).map((i) => i.id));

  // NudeNet detections are written at scan time, so images the filesystem
  // watcher added have none and would silently never match a label filter (or
  // falsely match "no detections at all"). The moment the query includes any
  // detection-backed clause, kick a background NudeNet pass over every image
  // not yet content-scanned — same seamless "background the task" flow as
  // Image Duplicates' Find Duplicates.
  const {
    status: scanStatus,
    progress: scanProgress,
    start,
  } = useJobPoll({
    onTerminal: (job) => {
      if (job.status === "completed") {
        queryClient.invalidateQueries({ queryKey: qk.images() });
      } else if (job.status === "failed" && job.error) {
        toast.error(job.error);
      }
    },
  });
  const scanning = scanStatus === "pending" || scanStatus === "running";

  const usesDetections = clauses.some((c) => fieldsByKey[c.fieldKey]?.category === "label");
  const scanKicked = useRef(false);
  useEffect(() => {
    if (!usesDetections) {
      scanKicked.current = false;
      return;
    }
    if (scanKicked.current) return;
    scanKicked.current = true;
    imageApi
      .scanContent()
      .then(({ job_id, missing }) => {
        if (missing > 0) start(job_id);
      })
      .catch((e) => toast.error(getErrorMessage(e)));
  }, [usesDetections, start]);

  async function quarantineSelected() {
    if (!selectedIds.size) return;
    const bytes = sumSizeOf(allImages ?? [], selectedIds);
    const note = liveClipAsk([...selectedIds], liveClips, liveReady);
    if (!(await confirm(quarantineAsk(selectedIds.size, bytes, note)))) return;
    setQuarantining(true);
    setError(null);
    try {
      await imageApi.quarantineBulk([...selectedIds]);
      selectNone();
      // GET /images excludes quarantined images
      await queryClient.invalidateQueries({ queryKey: qk.images() });
    } catch (e: unknown) {
      const message = e instanceof Error ? e.message : "Failed to quarantine selected images";
      setError(message);
    } finally {
      setQuarantining(false);
    }
  }

  return (
    <div className="p-4 md:p-8 space-y-6">
      <div>
        <PageTitle>Content Review</PageTitle>
        <p className="text-sm text-muted-foreground mt-1">
          Compose a query from detection labels. Results update live as you build it.
        </p>
      </div>

      <div className="rounded-lg border bg-card p-4">
        <QueryBuilder
          registry={contentReviewFields}
          clauses={clauses}
          fieldsByKey={fieldsByKey}
          onAdd={addClause}
          onRemove={removeClause}
          onUpdate={updateClause}
        />
      </div>

      {displayError && <p className="text-sm text-destructive">{displayError}</p>}

      {loading && !allImages && (
        <p className="text-center text-sm text-muted-foreground py-12">Loading images…</p>
      )}

      {scanning && (
        <WorkingState
          title="Scanning for content"
          message="Running detection on images…"
          progress={scanProgress}
        />
      )}

      {!scanning && allImages && allResults.length > 0 && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-3">
              <p className="text-sm text-muted-foreground">{allResults.length} results</p>
              <SelectAllNone onAll={() => selectAll(orderedIds)} onNone={selectNone} />
            </div>
            {selectedIds.size > 0 && (
              <Button
                size="sm"
                variant="destructive"
                disabled={quarantining}
                onClick={quarantineSelected}
                className="pointer-coarse:h-11"
              >
                <FolderX className="h-3.5 w-3.5" />
                Quarantine {selectedIds.size}
              </Button>
            )}
          </div>
          <ImageGrid
            images={allResults}
            selectedIds={selectedIds}
            onToggle={toggleId}
            onOpen={setViewingImg}
          />
        </>
      )}

      {!scanning && !loading && allImages && allResults.length === 0 && (
        <p className="text-center text-sm text-muted-foreground py-12">
          No results. Try adjusting your filters.
        </p>
      )}

      {viewingImg && (
        <ImageViewerModal
          img={viewingImg}
          // Without hover the count badge's list is out of reach, and a tap there opens this.
          detail={
            hoverless &&
            viewingImg.detections.length > 0 && (
              <ul
                aria-label="Detections"
                className="flex flex-wrap justify-center gap-x-3 gap-y-0.5 text-xs text-white/70"
              >
                {viewingImg.detections.map((d) => (
                  <li key={d.id}>
                    {detectionName(d.label)} {(d.confidence * 100).toFixed(0)}%
                  </li>
                ))}
              </ul>
            )
          }
          onClose={() => setViewingImg(null)}
        />
      )}
    </div>
  );
}
