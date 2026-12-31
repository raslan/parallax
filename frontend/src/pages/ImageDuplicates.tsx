import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { EmptyState } from "@/components/EmptyState";
import { FavoriteMark } from "@/components/FavoriteMark";
import { ImageThumbnail } from "@/components/ImageThumbnail";
import { ImageViewerModal } from "@/components/ImageViewerModal";
import { PageTitle } from "@/components/PageTitle";
import { DrawerPage } from "@/components/drawer/DrawerPage";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useBusyIds } from "@/hooks/useBusyIds";
import { useDrawer } from "@/hooks/useDrawer";
import { DuplicateCriteriaPanel } from "@/components/duplicates/DuplicateCriteriaPanel";
import { FileJobBadge, WithFileJob } from "@/components/files/FileJobState";
import { isBusy } from "@/lib/jobFilesStore";
import { RowContextMenu, RowMoreMenu } from "@/components/RowMenu";
import { ListSkeleton } from "@/components/Skeletons";
import { VirtualizedGrid } from "@/components/VirtualizedGrid";
import { WorkingState } from "@/components/WorkingState";
import { ScanMissingBar } from "@/components/browse/ScanMissingBar";
import { ShellBody } from "@/components/browse/ShellBody";
import { DuplicateActions, StaleResultsBanner } from "@/components/duplicates/DuplicateBars";
import { Checkbox } from "@/components/ui/checkbox";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useClusterImages } from "@/hooks/useClusterImages";
import { useImageBrowse } from "@/hooks/useImageBrowse";
import { useJobPoll } from "@/hooks/useJobPoll";
import { useLiveFiles } from "@/hooks/useLiveFiles";
import { useDeleteImageFiles } from "@/hooks/useDeleteImageFiles";
import { useScrollParent } from "@/hooks/useScrollParent";
import { seedFromGroups, useSeededSelection } from "@/hooks/useSeededSelection";
import { api, imageApi, qk } from "@/lib/api";
import { getErrorMessage } from "@/lib/api/client";
import { imageDefaultCriteria } from "@/lib/clusterImages";
import type { ImageGroup } from "@/lib/clusterImages";
import {
  LIVE_QUIET_MS,
  criteriaLine,
  ignoreLiveStream,
  loadCriteria,
  suggestsDeletions,
} from "@/lib/duplicateCriteria";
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
  isHeld,
  onToggle,
  onView,
}: {
  img: ImageFile;
  isChecked: boolean;
  isSuggested: boolean;
  /** A job holds it, so it cannot be ticked. */
  isHeld: boolean;
  onToggle: () => void;
  onView: () => void;
}) {
  const actions = buildRowActions({ onPlay: onView, path: img.path });
  return (
    <RowContextMenu actions={actions}>
      <div
        className={`relative rounded-md overflow-hidden border flex-1 min-w-[140px] max-w-[220px] max-md:max-w-none aspect-square transition-all ${
          isChecked
            ? "border-destructive/50 ring-1 ring-destructive/40"
            : "border-border hover:border-muted-foreground/50"
        }`}
      >
        <button
          type="button"
          aria-label={`View ${img.filename}`}
          onClick={onView}
          className="block h-full w-full cursor-pointer text-left"
        >
          <ImageThumbnail
            imageId={img.id}
            scannedAt={img.scanned_at}
            alt={img.filename}
            imgClassName="object-cover"
          />
          <span className="absolute bottom-0 inset-x-0 block bg-black/60 px-1.5 py-1">
            <span className="block truncate text-3xs text-white leading-tight">{img.filename}</span>
            <span className="block truncate text-3xs text-white/60 leading-tight" title={img.path}>
              {img.path}
            </span>
            <span className="block text-3xs text-white/60">{formatSize(img.size)}</span>
          </span>
        </button>

        {isHeld ? (
          <WithFileJob kind="image" file={img}>
            {(job) =>
              // Under the top row, which the favourite mark and KEEP hold.
              job && isBusy(job) && <FileJobBadge job={job} className="absolute top-9 left-1.5" />
            }
          </WithFileJob>
        ) : (
          <Checkbox
            aria-label={`Select ${img.filename}`}
            checked={isChecked}
            onCheckedChange={onToggle}
            // Further in on touch, so the card's clipped edge does not cut the hit area.
            className="touch-target pointer-coarse:top-3 pointer-coarse:left-3 absolute top-1.5 left-1.5 z-10 h-5 w-5 border-2 bg-background/80 data-[state=checked]:border-destructive data-[state=checked]:bg-destructive data-[state=checked]:text-white"
          />
        )}

        {isSuggested && (
          <div className="pointer-events-none absolute top-1.5 right-1.5 bg-primary/90 text-primary-foreground text-3xs font-semibold px-1.5 py-0.5 rounded z-10">
            KEEP
          </div>
        )}

        {img.favorite && (
          <span className="pointer-events-none absolute left-9 top-1.5 z-10 rounded-full bg-black/60 p-1 leading-none pointer-coarse:left-11">
            <FavoriteMark />
          </span>
        )}

        {/* A long press opens no context menu on an iPhone, so touch gets the actions' button. */}
        <div className="absolute bottom-10 left-2 hidden touch:block">
          <RowMoreMenu actions={actions} className="bg-black/60 text-white hover:bg-black/80" />
        </div>
      </div>
    </RowContextMenu>
  );
}

function ClusterCard({
  group,
  deleteIds,
  busy,
  onToggle,
  onView,
}: {
  group: ImageGroup;
  deleteIds: Set<number>;
  busy: ReadonlySet<number>;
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
            <span className="ml-2 text-destructive">{checkedCount} selected for deletion</span>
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
              isHeld={busy.has(img.id)}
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
  const [viewing, setViewing] = useState<ImageFile | null>(null);
  const [criteria, setCriteria] = useState<DuplicateCriteria>(() =>
    loadCriteria(localStorage, CRITERIA_KEY, imageDefaultCriteria),
  );
  useEffect(() => {
    localStorage.setItem(CRITERIA_KEY, JSON.stringify(criteria));
  }, [criteria]);
  const [resultsStale, setResultsStale] = useState(false);
  // The extraction and a delete write image rows, and the live stream reports those a tick
  // or two later. They are not changes from outside, so the stream is ignored until then.
  const quietUntil = useRef(0);
  const { shell, browse, view, matching, libraryId, builder, error, search, setSearch, scanBar } =
    useImageBrowse(DUPLICATE_HEAVY);

  // A file still queued or failed has no fingerprint to compare.
  const files = useMemo(() => (matching ?? []).filter((f) => f.status === "scanned"), [matching]);
  const { groups, groupedBy, isComputing: clustering } = useClusterImages(files, criteria);

  const busy = useBusyIds("image");
  const { seed, visible, held } = useMemo(
    () => seedFromGroups(groups, suggestsDeletions(groupedBy), busy),
    [groups, groupedBy, busy],
  );
  const {
    selected: deleteIds,
    toggle: toggleDelete,
    clear: clearDelete,
    reset: resetDelete,
  } = useSeededSelection(seed, visible, held);

  // Another library, folder or scope is another set of files: its picks do not carry over.
  const scopeKey = `${browse.library}|${browse.folder}|${browse.scope}`;
  const [seenScope, setSeenScope] = useState(scopeKey);
  if (seenScope !== scopeKey) {
    setSeenScope(scopeKey);
    resetDelete();
    setResultsStale(false);
  }

  const { deleting, deleteFiles } = useDeleteImageFiles(files);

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

  const handleDelete = async () => {
    await deleteFiles(deleteIds);
    quietUntil.current = Date.now() + LIVE_QUIET_MS;
  };

  const recoverable = sumSizeOf(files, deleteIds);
  const drawer = useDrawer("image-duplicates", []);

  const body = (
    <ShellBody
      shell={shell}
      scroller={scroller}
      icon={Copy}
      search={search}
      onSearch={setSearch}
      registry={imageFields}
      builder={builder}
      error={error}
      actions={
        <DuplicateActions
          groups={groups.length}
          clustering={clustering}
          selected={deleteIds.size}
          recoverable={recoverable}
          deleting={deleting}
          onDelete={() => void handleDelete()}
          onSuggested={resetDelete}
          onNone={clearDelete}
          options={{
            value: criteriaLine(criteria),
            onOpen: () => drawer.setOpen(true),
            hidden: drawer.docked && drawer.open,
          }}
          run={{
            label: "Extract",
            icon: ShieldCheck,
            busyLabel: "Extracting…",
            running: extracting,
            progress,
            disabled: extracting || libraryId === null,
            onRun: () => void handleExtract(),
          }}
        />
      }
    >
      <div className="space-y-4">
        {scanBar && <ScanMissingBar {...scanBar} />}

        {jobError && (
          <div className="rounded-md border border-destructive/30 bg-destructive/5 px-4 py-2 text-sm text-destructive">
            {jobError}
          </div>
        )}

        {resultsStale && groups.length > 0 && (
          <StaleResultsBanner
            message="Results may be incomplete — files changed."
            action="Extract"
            onAction={() => void handleExtract()}
            disabled={extracting}
          />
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
                  busy={busy}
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
    <div ref={pageRef} className="p-4 md:p-8">
      {viewing && <ImageViewerModal img={viewing} onClose={() => setViewing(null)} />}

      <TooltipProvider delayDuration={150}>
        <DrawerPage
          drawer={drawer}
          title="Duplicate criteria"
          description="Images must match on all of these."
          settings={
            <DuplicateCriteriaPanel
              images
              criteria={criteria}
              onChange={(patch) => setCriteria((prev) => ({ ...prev, ...patch }))}
              drawer={drawer}
            />
          }
        >
          <div className="space-y-6">
            <div>
              <PageTitle>Image Duplicates</PageTitle>
              <p className="text-sm text-muted-foreground mt-1">
                Matching recomputes as you change the criteria. Extract fills in the fingerprints
                Visual needs, for the folder and scope you have open.
              </p>
            </div>

            {body}
          </div>
        </DrawerPage>
      </TooltipProvider>
    </div>
  );
}
