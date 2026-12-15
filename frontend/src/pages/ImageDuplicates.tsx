import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, FolderX, Loader2, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { EmptyState } from "@/components/EmptyState";
import { ImageThumbnail } from "@/components/ImageThumbnail";
import { ImageViewerModal } from "@/components/ImageViewerModal";
import { PageTitle } from "@/components/PageTitle";
import { DuplicateCriteriaPanel } from "@/components/duplicates/DuplicateCriteriaPanel";
import { RowContextMenu, RowMoreMenu } from "@/components/RowMenu";
import { ListSkeleton } from "@/components/Skeletons";
import { VirtualizedGrid } from "@/components/VirtualizedGrid";
import { WorkingState } from "@/components/WorkingState";
import { ScanMissingBar } from "@/components/browse/ScanMissingBar";
import { ShellBody } from "@/components/browse/ShellBody";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useClusterImages } from "@/hooks/useClusterImages";
import { useImageBrowse } from "@/hooks/useImageBrowse";
import { useJobPoll } from "@/hooks/useJobPoll";
import { useLiveFiles } from "@/hooks/useLiveFiles";
import { useQuarantineImages } from "@/hooks/useQuarantineImages";
import { useScrollParent } from "@/hooks/useScrollParent";
import { seedFromGroups, useSeededSelection } from "@/hooks/useSeededSelection";
import { api, imageApi, qk } from "@/lib/api";
import { getErrorMessage } from "@/lib/api/client";
import { anyImageCriteriaEnabled, imageDefaultCriteria } from "@/lib/clusterImages";
import type { ImageGroup } from "@/lib/clusterImages";
import { LIVE_QUIET_MS, ignoreLiveStream, loadCriteria } from "@/lib/duplicateCriteria";
import { formatSize, sumSizeOf } from "@/lib/format";
import { imageFields } from "@/lib/imageFields";
import { scopeOptions } from "@/lib/libraryScope";
import { buildRowActions } from "@/lib/rowActions";
import type { HeavyField } from "@/types/catalogue";
import type { DuplicateCriteria } from "@/types/duplicate";
import type { ImageFile } from "@/types/image";

const DUPLICATE_HEAVY: HeavyField[] = ["phash"];
const CRITERIA_KEY = "parallax-image-dup-criteria";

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
  const actions = buildRowActions({ onPlay: onView, path: img.path });
  return (
    <RowContextMenu actions={actions}>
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

        <div
          role="checkbox"
          aria-checked={isChecked}
          aria-label={`Select ${img.filename}`}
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

        {isSuggested && (
          <div className="absolute top-1.5 right-1.5 bg-primary/90 text-primary-foreground text-3xs font-semibold px-1.5 py-0.5 rounded z-10">
            KEEP
          </div>
        )}

        {/* A long press opens no context menu on an iPhone, so touch gets the actions' button. */}
        <div
          className="absolute bottom-10 left-2 hidden touch:block"
          onClick={(e) => e.stopPropagation()}
        >
          <RowMoreMenu actions={actions} className="bg-black/60 text-white hover:bg-black/80" />
        </div>

        <div className="absolute bottom-0 inset-x-0 bg-black/60 px-1.5 py-1">
          <p className="truncate text-3xs text-white leading-tight">{img.filename}</p>
          <p className="truncate text-3xs text-white/60 leading-tight" title={img.path}>
            {img.path}
          </p>
          <p className="text-3xs text-white/60">{formatSize(img.size)}</p>
        </div>
      </div>
    </RowContextMenu>
  );
}

function ClusterCard({
  group,
  deleteIds,
  onToggle,
  onView,
}: {
  group: ImageGroup;
  deleteIds: Set<number>;
  onToggle: (id: number) => void;
  onView: (img: ImageFile) => void;
}) {
  const checkedCount = group.files.filter((img) => deleteIds.has(img.id)).length;
  return (
    <Card>
      <CardHeader className="pb-2 pt-4 px-4">
        <CardTitle className="text-sm font-normal text-muted-foreground">
          {group.files.length} copies
          {checkedCount > 0 && (
            <span className="ml-2 text-destructive">{checkedCount} selected for quarantine</span>
          )}
        </CardTitle>
      </CardHeader>
      <CardContent className="px-4 pb-4">
        {/* A grid on a phone, so a copy alone on the last line is no larger than the others. */}
        <div className="flex flex-wrap gap-3 max-md:grid max-md:grid-cols-[repeat(auto-fill,minmax(140px,1fr))]">
          {group.files.map((img) => (
            <ImageCard
              key={img.id}
              img={img}
              isChecked={deleteIds.has(img.id)}
              isSuggested={img.id === group.keep_id && !deleteIds.has(img.id)}
              onToggle={() => onToggle(img.id)}
              onView={() => onView(img)}
            />
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

export function ImageDuplicates() {
  const queryClient = useQueryClient();
  const [scroller, pageRef] = useScrollParent();
  const [search, setSearch] = useState("");
  const [viewing, setViewing] = useState<ImageFile | null>(null);
  const [criteria, setCriteria] = useState<DuplicateCriteria>(() =>
    loadCriteria(localStorage, CRITERIA_KEY, imageDefaultCriteria),
  );
  useEffect(() => {
    localStorage.setItem(CRITERIA_KEY, JSON.stringify(criteria));
  }, [criteria]);
  const [resultsStale, setResultsStale] = useState(false);
  // The extraction and a quarantine write image rows, and the live stream reports those a tick
  // or two later. They are not changes from outside, so the stream is ignored until then.
  const quietUntil = useRef(0);
  const { shell, browse, view, matching, libraryId, builder, error, scanBar } = useImageBrowse(
    "image-duplicates",
    search,
    DUPLICATE_HEAVY,
  );

  // A file still queued or failed has no fingerprint to compare.
  const files = useMemo(() => (matching ?? []).filter((f) => f.status === "scanned"), [matching]);
  const { groups, isComputing: clustering } = useClusterImages(files, criteria);

  // With no criterion the one group is everything, so nothing is picked for the user.
  const { seed, visible } = useMemo(
    () => seedFromGroups(anyImageCriteriaEnabled(criteria) ? groups : []),
    [groups, criteria],
  );
  const {
    selected: deleteIds,
    toggle: toggleDelete,
    reset: resetDelete,
  } = useSeededSelection(seed, visible);

  // Another library, folder or scope is another set of files: its picks do not carry over.
  const scopeKey = `${browse.library}|${browse.folder}|${browse.scope}`;
  const [seenScope, setSeenScope] = useState(scopeKey);
  if (seenScope !== scopeKey) {
    setSeenScope(scopeKey);
    resetDelete();
    setResultsStale(false);
  }

  const { quarantining, quarantine } = useQuarantineImages(files);

  const {
    status,
    progress,
    error: jobError,
    start,
    resume,
  } = useJobPoll({
    onTerminal: (job) => {
      quietUntil.current = Date.now() + LIVE_QUIET_MS;
      if (job.status === "completed") {
        void queryClient.invalidateQueries({ queryKey: ["catalogue"] });
        setResultsStale(false);
      }
      if (job.status === "failed" && job.error) toast.error(job.error);
    },
  });
  const extracting = status === "pending" || status === "running";

  const { data: allJobs } = useQuery({
    queryKey: qk.jobs(),
    queryFn: () => api.getJobs(100),
    refetchOnMount: "always",
  });
  useEffect(() => {
    if (libraryId === null || !allJobs) return;
    resume(allJobs, (j) => j.type === "image_duplicates" && j.library_id === libraryId);
  }, [libraryId, allJobs, resume]);

  useLiveFiles("image", libraryId, () => {
    if (ignoreLiveStream(extracting, quietUntil.current, Date.now())) return;
    setResultsStale(true);
  });

  const handleExtract = async () => {
    if (libraryId === null) return;
    try {
      const { job_id } = await imageApi.extractPhash(
        libraryId,
        scopeOptions(browse.scope, browse.folder),
      );
      start(job_id);
    } catch (e) {
      toast.error(getErrorMessage(e));
    }
  };

  const handleQuarantine = async () => {
    await quarantine(deleteIds);
    quietUntil.current = Date.now() + LIVE_QUIET_MS;
  };

  const recoverable = sumSizeOf(files, deleteIds);
  const panel = (
    <DuplicateCriteriaPanel
      images
      criteria={criteria}
      onChange={(patch) => setCriteria((prev) => ({ ...prev, ...patch }))}
    />
  );

  const body = (
    <ShellBody
      shell={shell}
      scroller={scroller}
      icon={Copy}
      search={search}
      onSearch={setSearch}
      registry={imageFields}
      builder={builder}
      sheetChildren={
        <div className="space-y-1.5">
          <p className="text-xs text-muted-foreground">Duplicate criteria</p>
          {panel}
        </div>
      }
      error={error}
    >
      <div className="space-y-4">
        {scanBar && <ScanMissingBar {...scanBar} />}

        {jobError && (
          <div className="rounded-md border border-destructive/30 bg-destructive/5 px-4 py-2 text-sm text-destructive">
            {jobError}
          </div>
        )}

        {resultsStale && groups.length > 0 && (
          <div className="flex items-center justify-between gap-x-3 gap-y-2 max-sm:flex-wrap rounded-md border border-amber-500/30 bg-amber-500/5 px-4 py-2 text-sm">
            <span className="text-amber-400">Results may be incomplete — files changed.</span>
            <Button
              size="sm"
              variant="outline"
              onClick={() => void handleExtract()}
              disabled={extracting}
              className="ml-auto shrink-0 pointer-coarse:h-11"
            >
              Extract
            </Button>
          </div>
        )}

        {groups.length > 0 && (
          <div className="flex items-center justify-between gap-3 max-sm:flex-wrap rounded-lg border border-border bg-card px-4 py-3">
            <p className="text-sm max-sm:w-full">
              <span className="font-semibold tabular-nums font-mono">{groups.length}</span>{" "}
              duplicate group{groups.length !== 1 ? "s" : ""} found
              {clustering && (
                <span className="text-muted-foreground ml-2 inline-flex items-center gap-1">
                  <Loader2 className="h-3 w-3 animate-spin" /> recomputing…
                </span>
              )}
              {deleteIds.size > 0 && (
                <span className="text-muted-foreground ml-2">
                  ·{" "}
                  <span className="font-mono font-semibold text-foreground">{deleteIds.size}</span>{" "}
                  selected for quarantine
                  {recoverable > 0 && <span> · {formatSize(recoverable)} recoverable</span>}
                </span>
              )}
            </p>
            <Button
              variant="destructive"
              size="sm"
              onClick={() => void handleQuarantine()}
              disabled={quarantining || deleteIds.size === 0}
              className="ml-auto shrink-0 pointer-coarse:h-11"
            >
              {quarantining ? (
                <Loader2 className="h-3.5 w-3.5 mr-2 animate-spin" />
              ) : (
                <FolderX className="h-3.5 w-3.5 mr-2" />
              )}
              {quarantining ? "Quarantining…" : `Quarantine ${deleteIds.size} Selected`}
            </Button>
          </div>
        )}

        {!view || !matching ? (
          <ListSkeleton rows={6} />
        ) : files.length === 0 ? (
          <EmptyState
            icon={Copy}
            title="No files to compare"
            description="Nothing in this folder and scope, or the filters hide it all."
            size="sm"
          />
        ) : groups.length > 0 ? (
          <VirtualizedGrid
            mode="list"
            dynamicHeight
            items={groups}
            getKey={(group) => group.keep_id}
            itemHeight={220}
            scrollElement={scroller}
            // A list adds no gap between its rows, so each card brings its own.
            renderItem={(group) => (
              <div className="pb-4">
                <ClusterCard
                  group={group}
                  deleteIds={deleteIds}
                  onToggle={toggleDelete}
                  onView={setViewing}
                />
              </div>
            )}
          />
        ) : extracting || clustering ? (
          <WorkingState
            title="Finding duplicates"
            message={extracting ? "Extracting perceptual hashes…" : "Comparing files…"}
            progress={extracting ? progress : null}
          />
        ) : (
          <EmptyState
            icon={Copy}
            title="No duplicates found"
            description="No pictures match every criterion. Loosen one, or Extract if some have no fingerprint yet."
          />
        )}
      </div>
    </ShellBody>
  );

  return (
    <div ref={pageRef} className="p-4 md:p-8 space-y-6">
      {/* On a phone the button takes its own line, so the text keeps the width. */}
      <div className="flex items-start justify-between gap-4 max-sm:flex-wrap">
        <div>
          <PageTitle>Image Duplicates</PageTitle>
          <p className="text-sm text-muted-foreground mt-1">
            Matching recomputes as you change the criteria. Extract fills in the fingerprints Visual
            needs, for the folder and scope you have open.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0 max-sm:w-full max-sm:*:flex-1 pointer-coarse:*:h-11">
          <Button onClick={() => void handleExtract()} disabled={extracting || libraryId === null}>
            {extracting ? (
              <>
                <Loader2 className="h-3.5 w-3.5 mr-2 animate-spin" />
                Extracting… {Math.round(progress)}%
              </>
            ) : (
              <>
                <ShieldCheck className="h-3.5 w-3.5 mr-2" />
                Extract
              </>
            )}
          </Button>
        </div>
      </div>

      <div className="rounded-lg border bg-card p-4">{panel}</div>

      {body}

      {viewing && <ImageViewerModal img={viewing} onClose={() => setViewing(null)} />}
    </div>
  );
}
