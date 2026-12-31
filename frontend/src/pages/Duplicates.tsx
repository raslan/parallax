import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { Copy, ShieldCheck, Play } from "lucide-react";
import { EmptyState } from "@/components/EmptyState";
import { FavoriteMark } from "@/components/FavoriteMark";
import { RowContextMenu, RowMoreMenu } from "@/components/RowMenu";
import { buildRowActions } from "@/lib/rowActions";
import { ShellBody } from "@/components/browse/ShellBody";
import { VirtualizedGrid } from "@/components/VirtualizedGrid";
import { useShellPlace } from "@/hooks/useShellPlace";
import { useScrollParent } from "@/hooks/useScrollParent";
import { useShellVideoFiles } from "@/hooks/useShellFiles";
import { scopeOptions } from "@/lib/libraryScope";
import { videoFields } from "@/lib/videoFields";
import type { HeavyField } from "@/types/catalogue";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { getErrorMessage } from "@/lib/api/client";
import { DuplicateActions, StaleResultsBanner } from "@/components/duplicates/DuplicateBars";
import { Checkbox } from "@/components/ui/checkbox";
import { ListSkeleton } from "@/components/Skeletons";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { api, qk } from "@/lib/api";
import type { DuplicateGroup } from "@/lib/clusterDuplicates";
import {
  CRITERIA_KEY,
  LIVE_QUIET_MS,
  criteriaLine,
  audioDialsStale,
  criteriaReachFurther,
  ignoreLiveStream,
  loadCriteria,
  measuredAudioDials,
  suggestsDeletions,
} from "@/lib/duplicateCriteria";
import type { DuplicateCriteria } from "@/types/duplicate";
import type { VideoFile } from "@/types/file";
import { VideoPlayerModal } from "@/components/VideoPlayerModal";
import { VideoThumbnail } from "@/components/VideoThumbnail";
import { DuplicateCriteriaPanel } from "@/components/duplicates/DuplicateCriteriaPanel";
import { FileJobBadge, WithFileJob } from "@/components/files/FileJobState";
import { isBusy } from "@/lib/jobFilesStore";
import { formatSize, formatDuration, formatBitrate } from "@/lib/format";
import { useLiveFiles } from "@/hooks/useLiveFiles";
import { useJobPoll } from "@/hooks/useJobPoll";
import { seedFromGroups, useSeededSelection } from "@/hooks/useSeededSelection";
import { WorkingState } from "@/components/WorkingState";
import { useClusterDuplicates } from "@/hooks/useClusterDuplicates";
import { movePerLibrary, useMoveToOriginals } from "@/hooks/useMoveToOriginals";
import { PageTitle } from "@/components/PageTitle";
import { DrawerPage } from "@/components/drawer/DrawerPage";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useBusyIds } from "@/hooks/useBusyIds";
import { useDrawer } from "@/hooks/useDrawer";
import { TapHint } from "@/components/TapHint";

// Stable reference so `files` doesn't get a fresh `[]` identity every render
// while the query has no data yet (e.g. still loading, or erroring with no
// backend) — a fresh identity would re-trigger the `groups`-driven effect
// below every render and infinite-loop.
const EMPTY_FILES: VideoFile[] = [];

function FileCard({
  file,
  isChecked,
  isSuggested,
  isHeld,
  onToggle,
  onPlay,
}: {
  file: VideoFile;
  isChecked: boolean;
  isSuggested: boolean;
  /** A job holds it, so it cannot be ticked. */
  isHeld: boolean;
  onToggle: () => void;
  onPlay: () => void;
}) {
  const actions = buildRowActions({ onPlay, path: file.path });
  return (
    <RowContextMenu actions={actions}>
      <div
        className={`h-full rounded-lg border p-3 space-y-2 transition-colors ${
          isChecked ? "border-destructive/40 bg-destructive/5" : "border-border"
        }`}
      >
        <div className="relative aspect-video w-full rounded overflow-hidden bg-muted group/thumb">
          <VideoThumbnail
            fileId={file.id}
            alt={file.filename}
            imgClassName="w-full h-full object-cover"
            iconClassName="h-6 w-6 text-muted-foreground"
          />
          {/* Without hover the glyph stays, on its own disc so the picture is not dimmed. */}
          <button
            onClick={onPlay}
            aria-label="Play video"
            className="absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 group-hover/thumb:opacity-100 transition-opacity touch:bg-transparent touch:opacity-100"
          >
            <span className="touch:rounded-full touch:bg-black/60 touch:p-2.5">
              <Play className="h-6 w-6 text-white fill-white" />
            </span>
          </button>
          {/* A long press opens no context menu on an iPhone, so touch gets the actions' button. */}
          <div className="absolute bottom-3 left-3 hidden touch:block">
            <RowMoreMenu actions={actions} className="bg-black/60 text-white hover:bg-black/80" />
          </div>
          {isHeld ? (
            <WithFileJob kind="video" file={file}>
              {(job) =>
                job &&
                isBusy(job) && <FileJobBadge job={job} className="absolute top-1.5 left-1.5" />
              }
            </WithFileJob>
          ) : (
            <Checkbox
              aria-label={`Select ${file.filename}`}
              checked={isChecked}
              onCheckedChange={onToggle}
              onClick={(e) => e.stopPropagation()}
              // Further in on touch, so the clipped edge does not cut the hit area.
              className="touch-target pointer-coarse:top-3 pointer-coarse:left-3 absolute top-1.5 left-1.5 z-10 h-5 w-5 border-2 bg-background/80 data-[state=checked]:border-destructive data-[state=checked]:bg-destructive data-[state=checked]:text-white"
            />
          )}
          {isSuggested && (
            <div className="absolute top-1.5 right-1.5 bg-primary/90 text-primary-foreground text-3xs font-semibold px-1.5 py-0.5 rounded z-10">
              KEEP
            </div>
          )}
        </div>
        <div className="flex min-w-0 items-start gap-1">
          <TapHint content={file.filename}>
            <p
              className="min-w-0 text-xs font-medium wrap-anywhere md:truncate"
              title={file.filename}
            >
              {file.filename}
            </p>
          </TapHint>
          {file.favorite && <FavoriteMark className="mt-0.5" />}
        </div>
        <TapHint content={file.path}>
          <p className="text-xs text-muted-foreground wrap-anywhere md:truncate" title={file.path}>
            {file.path}
          </p>
        </TapHint>
        <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground tabular-nums">
          <span className="font-mono">{formatSize(file.size)}</span>
          {file.duration != null && (
            <span className="font-mono">{formatDuration(file.duration)}</span>
          )}
          {file.video_bitrate != null && (
            <span className="font-mono">{formatBitrate(file.video_bitrate)}</span>
          )}
          {file.codec_name && (
            <Badge variant="secondary" className="text-xs px-1 py-0">
              {file.codec_name}
            </Badge>
          )}
        </div>
      </div>
    </RowContextMenu>
  );
}

function GroupCard({
  group,
  deleteIds,
  busy,
  onToggle,
  onPlay,
}: {
  group: DuplicateGroup;
  deleteIds: Set<number>;
  busy: ReadonlySet<number>;
  onToggle: (id: number) => void;
  onPlay: (f: VideoFile) => void;
}) {
  const checkedCount = group.files.filter((f) => deleteIds.has(f.id)).length;
  return (
    <Card>
      <CardHeader className="pb-2 max-sm:px-3">
        <CardTitle className="text-sm text-muted-foreground font-normal">
          {group.files.length} copies · {formatSize(group.files[0]!.size)}
          {checkedCount > 0 && (
            <span className="ml-2 text-destructive">{checkedCount} selected for deletion</span>
          )}
        </CardTitle>
      </CardHeader>
      <CardContent className="max-sm:px-3">
        {/* No independent scroll region here on purpose — a nested overflow:auto
            container (even unbounded) can end up with a sub-pixel sliver of real
            overflow, which steals the first tick of a scroll gesture from the
            outer group list. Every group's files render fully; the outer list's
            virtualization already bounds how many groups are mounted at once. */}
        <div className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-3">
          {group.files.map((f) => (
            <FileCard
              key={f.id}
              file={f}
              isChecked={deleteIds.has(f.id)}
              isSuggested={f.id === group.keep_id && !deleteIds.has(f.id)}
              isHeld={busy.has(f.id)}
              onToggle={() => onToggle(f.id)}
              onPlay={() => onPlay(f)}
            />
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

// Shown in place of the empty state while a real duplicate scan is actually
// running (extraction job or client-side clustering) — otherwise "No
// duplicates found" reads as a false negative while work is still in flight.
function DuplicatesWorkingState({
  extracting,
  progress,
}: {
  extracting: boolean;
  progress: number;
}) {
  return extracting ? (
    <WorkingState title="Finding duplicates" message="Scanning your library…" progress={progress} />
  ) : (
    <WorkingState title="Finding duplicates" message="Comparing files…" progress={null} />
  );
}

// The values clustering reads; the slim catalogue row carries only whether a file has them.
const DUPLICATE_HEAVY: HeavyField[] = ["phash", "phash_frames", "byte_hash", "shared_audio"];

export function Duplicates() {
  const queryClient = useQueryClient();
  const [scroller, pageRef] = useScrollParent();
  const { builder, search, setSearch } = useShellPlace("video", videoFields);
  const { evaluate } = builder;
  const {
    shell,
    browse,
    libraryId: selectedId,
    files: scoped,
    heavyQ,
  } = useShellVideoFiles(DUPLICATE_HEAVY);
  const [playingFile, setPlayingFile] = useState<VideoFile | null>(null);
  const [criteria, setCriteria] = useState<DuplicateCriteria>(loadCriteria);
  const [resultsStale, setResultsStale] = useState(false);
  // Criteria the last successful extraction was scoped with — if the current
  // criteria could now include a pair that wasn't a candidate then, results
  // may be incomplete until Extract runs again. Plain state rather than a
  // ref: both writers (extract-completion callback, scope-change reset)
  // already trigger a re-render via other state changes, and reading a ref
  // during render (even indirectly, inside a useMemo) trips the React
  // Compiler's ref-safety analysis once the derived expression gets big
  // enough for it to bail out of memoizing the callback.
  const [lastExtractedCriteria, setLastExtractedCriteria] = useState<DuplicateCriteria | null>(
    null,
  );
  // Extract writes file rows, and the live stream reports those a tick or two after the job
  // says it is done — they are not changes from outside, so the stream is ignored until then
  // (see `ignoreLiveStream`). Both refs are only read inside callbacks, never during render.
  const quietUntil = useRef(0);
  // The criteria the running Extract was started with. `criteria` itself may have been edited
  // by the time the job finishes, and the results were measured with the sent ones.
  const sentCriteria = useRef<DuplicateCriteria | null>(null);

  useEffect(() => {
    localStorage.setItem(CRITERIA_KEY, JSON.stringify(criteria));
  }, [criteria]);

  const { data: allJobs } = useQuery({
    queryKey: qk.jobs(),
    queryFn: () => api.getJobs(100),
    refetchOnMount: "always",
  });

  const {
    status,
    progress,
    error: jobError,
    start,
    resume,
  } = useJobPoll({
    onTerminal: (job) => {
      quietUntil.current = Date.now() + LIVE_QUIET_MS;
      if (job.status === "completed" && selectedId != null) {
        void queryClient.invalidateQueries({ queryKey: ["catalogue"] });
        setResultsStale(false);
        setLastExtractedCriteria(sentCriteria.current ?? criteria);
      }
      if (job.status === "failed" && job.error) {
        toast.error(job.error);
      }
    },
  });
  const extracting = status === "pending" || status === "running";

  const resumeRun = useEffectEvent((jobs: NonNullable<typeof allJobs>, library: number) =>
    resume(jobs, (j) => j.type === "duplicates" && j.library_id === library),
  );
  useEffect(() => {
    if (selectedId && allJobs) resumeRun(allJobs, selectedId);
  }, [selectedId, allJobs]);

  // Files that scanned (or were never scanned), in the open folder and scope, past the filters and
  // the name box. A file still queued, transcoding or failed has no signals to compare.
  const files = useMemo(
    () =>
      (scoped ?? EMPTY_FILES).filter(
        (f) =>
          (f.status === "done" || f.status === "unknown") &&
          evaluate(f) &&
          f.filename.toLowerCase().includes(search.trim().toLowerCase()),
      ),
    [scoped, evaluate, search],
  );
  const { deleting, deleteFiles } = useMoveToOriginals(files, {
    kind: "video",
    noun: "file",
    move: (picked, drop) => movePerLibrary(files, picked, api.deleteDuplicates, drop),
    refresh: [qk.libraries()],
  });
  const filesLoading = !scoped || heavyQ.isLoading;

  useLiveFiles("video", selectedId, () => {
    if (ignoreLiveStream(extracting, quietUntil.current, Date.now())) return;
    setResultsStale(true);
  });

  const { groups, groupedBy, isComputing: clustering } = useClusterDuplicates(files, criteria);

  // The delete selection follows the computed groups (new files loaded, or
  // criteria changed): "everyone except the suggested keep" in each group,
  // with the user's own ticks and unticks laid over the top so they survive a
  // recompute. With zero criteria enabled, clusterDuplicates returns one
  // pass-through group containing the entire library (spec'd behavior) —
  // auto-selecting the whole library for deletion there would be dangerous, so
  // nothing is seeded or visible in that case and the selection stays empty.
  const busy = useBusyIds("video");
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

  // Another library, folder or scope is another set of files: its picks and its extraction baseline
  // do not carry over.
  const scopeKey = `${browse.library}|${browse.folder}|${browse.scope}`;
  const [seenScope, setSeenScope] = useState(scopeKey);
  if (seenScope !== scopeKey) {
    setSeenScope(scopeKey);
    resetDelete();
    setLastExtractedCriteria(null);
  }

  const handleExtract = async () => {
    if (!selectedId) return;
    sentCriteria.current = criteria;
    try {
      const { job_id } = await api.findDuplicates(
        selectedId,
        criteria,
        scopeOptions(browse.scope, browse.folder),
      );
      start(job_id);
    } catch (e) {
      toast.error(getErrorMessage(e));
    }
  };

  const handleDelete = async () => {
    if (await deleteFiles(deleteIds)) clearDelete();
  };

  // Three causes for "results may be incomplete": files changed on disk (useLiveFiles above), the
  // criteria now reach further than what was last extracted for (a tolerance loosened, a new
  // extraction-tier signal just enabled), or the two Shared audio sliders that change what the
  // server measures no longer match what the stored values were measured with. That baseline is
  // recorded by the server with the job, so it survives a reload.
  const criteriaOutgrewExtraction = useMemo(
    () => lastExtractedCriteria !== null && criteriaReachFurther(criteria, lastExtractedCriteria),
    [criteria, lastExtractedCriteria],
  );
  const measuredDials = useMemo(
    () => measuredAudioDials(allJobs ?? [], "duplicates", selectedId),
    [allJobs, selectedId],
  );
  const dialsStale = useMemo(
    () => audioDialsStale(criteria, measuredDials, lastExtractedCriteria),
    [criteria, measuredDials, lastExtractedCriteria],
  );
  const showStaleBanner = resultsStale || criteriaOutgrewExtraction || dialsStale;

  const recoverable = groups.reduce(
    (sum, g) => sum + g.files.filter((f) => deleteIds.has(f.id)).reduce((s, f) => s + f.size, 0),
    0,
  );

  const drawer = useDrawer("duplicates", []);
  const onCriteria = (patch: Partial<DuplicateCriteria>) =>
    setCriteria((prev) => ({ ...prev, ...patch }));

  const body = (
    <ShellBody
      shell={shell}
      scroller={scroller}
      icon={Copy}
      search={search}
      onSearch={setSearch}
      registry={videoFields}
      builder={builder}
      error={heavyQ.error ? { error: heavyQ.error, retry: () => void heavyQ.refetch() } : null}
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
            disabled: extracting || !selectedId,
            onRun: () => void handleExtract(),
          }}
        />
      }
    >
      <div className="space-y-4">
        {jobError && (
          <div className="rounded-md border border-destructive/30 bg-destructive/5 px-4 py-2 text-sm text-destructive">
            {jobError}
          </div>
        )}

        {showStaleBanner && groups.length > 0 && (
          <StaleResultsBanner
            message={
              resultsStale || criteriaOutgrewExtraction
                ? `Results may be incomplete — ${resultsStale ? "files changed" : "criteria now reach further than the last extract"}.`
                : "Shared audio was measured with different Sounds alike / Shared for at least settings than the ones set now."
            }
            action="Extract"
            onAction={handleExtract}
            disabled={extracting}
          />
        )}

        {filesLoading && <ListSkeleton rows={6} />}

        {!filesLoading && files.length > 0 && groups.length === 0 && (extracting || clustering) && (
          <DuplicatesWorkingState extracting={extracting} progress={progress} />
        )}

        {!filesLoading && files.length > 0 && groups.length === 0 && !extracting && !clustering && (
          <EmptyState
            icon={Copy}
            title="No duplicates found"
            description="No files match every enabled criterion. Adjust criteria in Options, or Extract if a signal is missing."
          />
        )}

        {!filesLoading && files.length === 0 && (
          <EmptyState
            icon={Copy}
            title="No files to compare"
            description="Nothing in this folder and scope, or the filters hide it all."
            size="sm"
          />
        )}

        {groups.length > 0 && (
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
                <GroupCard
                  group={group}
                  deleteIds={deleteIds}
                  busy={busy}
                  onToggle={toggleDelete}
                  onPlay={setPlayingFile}
                />
              </div>
            )}
          />
        )}
      </div>
    </ShellBody>
  );

  return (
    <div ref={pageRef} className="p-4 md:p-8">
      {playingFile && (
        <VideoPlayerModal
          catalogue="video"
          file={playingFile}
          streamUrl={api.streamUrl(playingFile.id)}
          subtitleTracksUrl={api.subtitleTracksUrl(playingFile.id)}
          onClose={() => setPlayingFile(null)}
        />
      )}

      <TooltipProvider delayDuration={150}>
        <DrawerPage
          drawer={drawer}
          title="Duplicate criteria"
          description="Videos must match on all of these."
          settings={
            <DuplicateCriteriaPanel criteria={criteria} onChange={onCriteria} drawer={drawer} />
          }
        >
          <div className="space-y-6">
            <div>
              <PageTitle>Duplicates</PageTitle>
              <p className="text-sm text-muted-foreground mt-1">
                Toggle criteria in Options — matching recomputes instantly. Extract fills in the
                visual/audio/byte-hash signals those criteria need, for the folder and scope you
                have open.
              </p>
            </div>

            {body}
          </div>
        </DrawerPage>
      </TooltipProvider>
    </div>
  );
}
