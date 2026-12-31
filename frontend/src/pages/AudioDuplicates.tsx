import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { Copy, ScanSearch } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { EmptyState } from "@/components/EmptyState";
import { PageTitle } from "@/components/PageTitle";
import { DrawerPage } from "@/components/drawer/DrawerPage";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useBusyIds } from "@/hooks/useBusyIds";
import { useDrawer } from "@/hooks/useDrawer";
import { ListSkeleton } from "@/components/Skeletons";
import { VideoPlayerModal } from "@/components/VideoPlayerModal";
import { VirtualizedGrid } from "@/components/VirtualizedGrid";
import { WorkingState } from "@/components/WorkingState";
import { AudioDuplicateCriteriaPanel } from "@/components/audio-duplicates/AudioDuplicateCriteriaPanel";
import { FileJobBadge, WithFileJob } from "@/components/files/FileJobState";
import { isBusy } from "@/lib/jobFilesStore";
import { ShellBody } from "@/components/browse/ShellBody";
import { FileListRow } from "@/components/FileSelectGrid";
import { Badge } from "@/components/ui/badge";
import { DuplicateActions, StaleResultsBanner } from "@/components/duplicates/DuplicateBars";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useDeleteAudioFiles } from "@/hooks/useDeleteAudioFiles";
import { useJobPoll } from "@/hooks/useJobPoll";
import { useLiveFiles } from "@/hooks/useLiveFiles";
import { useShellPlace } from "@/hooks/useShellPlace";
import { useScrollParent } from "@/hooks/useScrollParent";
import { seedFromGroups, useSeededSelection } from "@/hooks/useSeededSelection";
import { useShellAudioFiles } from "@/hooks/useShellFiles";
import { useWorkerRequest } from "@/hooks/useWorkerRequest";
import { api, audioDuplicatesApi, audioFilesApi, qk } from "@/lib/api";
import { getErrorMessage } from "@/lib/api/client";
import { audioFields } from "@/lib/audioFields";
import type {
  AudioDuplicateGroup,
  ClusterRequest,
  ClusterResponse,
} from "@/lib/clusterAudioDuplicates";
import {
  AUDIO_CRITERIA_KEY,
  LIVE_QUIET_MS,
  criteriaLine,
  audioCriteriaReachFurther,
  audioDialsStale,
  ignoreLiveStream,
  loadAudioCriteria,
  measuredAudioDials,
  suggestsDeletions,
} from "@/lib/duplicateCriteria";
import { searchByName } from "@/lib/fileRows";
import { formatBitrate, formatDuration, formatSize } from "@/lib/format";
import { scopeOptions } from "@/lib/libraryScope";
import type { AudioFile } from "@/types/audio";
import type { AudioDuplicateCriteria } from "@/types/audioDuplicate";
import type { HeavyField } from "@/types/catalogue";

// What matching and the keeper choice read beyond the slim catalogue row.
const DUPLICATE_HEAVY: HeavyField[] = ["shared_audio"];

// Stable references: a fresh `[]` every render would re-trigger the clustering effect.
const EMPTY_FILES: AudioFile[] = [];
const EMPTY_GROUPS: AudioDuplicateGroup[] = [];

const createClusterWorker = () =>
  new Worker(new URL("@/lib/clusterAudioDuplicates.worker.ts", import.meta.url), {
    type: "module",
  });

// Runs clusterAudioDuplicates() in a Web Worker so the O(n^2) fingerprint stage never blocks
// the main thread.
function useClusterAudioDuplicates(files: AudioFile[], criteria: AudioDuplicateCriteria) {
  const request = useMemo(() => ({ files, criteria }), [files, criteria]);
  const { response, pending } = useWorkerRequest<ClusterRequest, ClusterResponse>(
    createClusterWorker,
    request,
    { initialPending: false },
  );
  return { groups: response?.groups ?? EMPTY_GROUPS, isComputing: pending };
}

const COLUMN = "shrink-0 font-mono text-xs text-muted-foreground tabular-nums";

// The row's own cells, not a box of them: a stacked row can then wrap them one by one.
function DuplicateColumns({ file }: { file: AudioFile }) {
  return (
    <>
      <span className={COLUMN}>{formatSize(file.size)}</span>
      {file.duration != null && <span className={COLUMN}>{formatDuration(file.duration)}</span>}
      {file.bitrate != null && <span className={COLUMN}>{formatBitrate(file.bitrate)}</span>}
      {file.codec_name && (
        <Badge variant="secondary" className="shrink-0 px-1 py-0 text-xs">
          {file.codec_name}
        </Badge>
      )}
    </>
  );
}

function GroupCard({
  group,
  deleteIds,
  busy,
  onToggle,
  onPlay,
}: {
  group: AudioDuplicateGroup;
  deleteIds: Set<number>;
  busy: ReadonlySet<number>;
  onToggle: (id: number) => void;
  onPlay: (f: AudioFile) => void;
}) {
  const checkedCount = group.files.filter((f) => deleteIds.has(f.id)).length;
  return (
    <Card>
      <CardHeader className="pb-2 max-sm:px-3">
        <CardTitle className="text-sm font-normal text-muted-foreground">
          {group.files.length} copies · {formatSize(group.files[0]!.size)}
          {checkedCount > 0 && (
            <span className="ml-2 text-destructive">{checkedCount} selected for deletion</span>
          )}
        </CardTitle>
      </CardHeader>
      <CardContent className="max-sm:px-3">
        <div className="flex flex-col gap-2">
          {group.files.map((f) => {
            const isSuggested = f.id === group.keep_id && !deleteIds.has(f.id);
            return (
              <FileListRow
                key={f.id}
                file={f}
                bordered
                // Which copy goes is decided by the name, so a stacked row shows all of it.
                className="stacked:h-auto stacked:min-h-12 stacked:py-1.5"
                name={
                  <span
                    className="min-w-0 flex-1 truncate font-mono text-sm text-muted-foreground stacked:flex-none stacked:whitespace-normal stacked:wrap-anywhere"
                    title={f.path}
                  >
                    {f.filename}
                  </span>
                }
                clickAction="play"
                selectable={!busy.has(f.id)}
                // Keeps the tick's place on a held file; a click still plays it.
                selecting={busy.has(f.id) ? true : undefined}
                selected={deleteIds.has(f.id)}
                onToggle={() => onToggle(f.id)}
                onPlay={() => onPlay(f)}
                columns={<DuplicateColumns file={f} />}
                trailing={
                  <>
                    {busy.has(f.id) && (
                      <WithFileJob kind="audio" file={f}>
                        {(job) => job && isBusy(job) && <FileJobBadge job={job} />}
                      </WithFileJob>
                    )}
                    {isSuggested && (
                      <span className="shrink-0 rounded bg-primary/90 px-1.5 py-0.5 text-3xs font-semibold text-primary-foreground">
                        KEEP
                      </span>
                    )}
                  </>
                }
              />
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}

export function AudioDuplicates() {
  const queryClient = useQueryClient();
  const [scroller, pageRef] = useScrollParent();
  const { builder, search, setSearch } = useShellPlace("audio", audioFields);
  const { evaluate } = builder;
  const {
    shell,
    browse,
    libraryId: selectedId,
    files: scoped,
    heavyQ,
  } = useShellAudioFiles(DUPLICATE_HEAVY);
  const [playingFile, setPlayingFile] = useState<AudioFile | null>(null);
  const [criteria, setCriteria] = useState<AudioDuplicateCriteria>(loadAudioCriteria);
  const [resultsStale, setResultsStale] = useState(false);
  const [lastExtractedCriteria, setLastExtractedCriteria] = useState<AudioDuplicateCriteria | null>(
    null,
  );
  // This page's own run writes file rows, and the live stream reports those a tick or two
  // after the job says it is done — they are not changes from outside, so the stream is
  // ignored until then (see `ignoreLiveStream`). Both refs are only read inside callbacks.
  const quietUntil = useRef(0);
  // The criteria the running Find duplicates was started with: `criteria` may have been
  // edited by the time the job finishes, and the results were measured with the sent ones.
  const sentCriteria = useRef<AudioDuplicateCriteria | null>(null);

  useEffect(() => {
    localStorage.setItem(AUDIO_CRITERIA_KEY, JSON.stringify(criteria));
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
    resume(jobs, (j) => j.type === "audio_duplicates" && j.library_id === library),
  );
  useEffect(() => {
    if (selectedId && allJobs) resumeRun(allJobs, selectedId);
  }, [selectedId, allJobs]);

  // The open folder and scope, past the filters and the name box.
  const files = useMemo(
    () =>
      scoped
        ? searchByName(
            scoped.filter((f) => evaluate(f)),
            search,
          )
        : EMPTY_FILES,
    [scoped, evaluate, search],
  );
  const filesLoading = !scoped || heavyQ.isLoading;

  useLiveFiles("audio", selectedId, () => {
    if (ignoreLiveStream(extracting, quietUntil.current, Date.now())) return;
    setResultsStale(true);
  });

  const { groups, isComputing: clustering } = useClusterAudioDuplicates(files, criteria);

  // The delete selection follows the computed groups — "everyone except the
  // suggested keep" in each group — with the user's own ticks laid over the top
  // so they survive a recompute. Nothing is seeded when no criteria are
  // enabled (clusterAudioDuplicates returns nothing then anyway).
  const busy = useBusyIds("audio");
  const { seed, visible, held } = useMemo(
    () => seedFromGroups(groups, suggestsDeletions(criteria), busy),
    [groups, criteria, busy],
  );
  const {
    selected: deleteIds,
    toggle: toggleDelete,
    clear: clearDelete,
    reset: resetDelete,
  } = useSeededSelection(seed, visible, held);
  const { deleting, deleteFiles } = useDeleteAudioFiles(files);

  // Another library, folder or scope is another set of files: its picks and its run baseline do
  // not carry over.
  const scopeKey = `${browse.library}|${browse.folder}|${browse.scope}`;
  const [seenScope, setSeenScope] = useState(scopeKey);
  if (seenScope !== scopeKey) {
    setSeenScope(scopeKey);
    resetDelete();
    setLastExtractedCriteria(null);
  }

  const handleFindDuplicates = async () => {
    if (!selectedId) return;
    sentCriteria.current = criteria;
    try {
      const { job_id } = await audioDuplicatesApi.findDuplicates(
        selectedId,
        criteria,
        scopeOptions(browse.scope, browse.folder),
      );
      start(job_id);
    } catch (e) {
      toast.error(getErrorMessage(e));
    }
  };

  // "Results may be incomplete": files changed on disk (useLiveFiles), the criteria now reach
  // further than the last Find duplicates run, or the two Shared audio sliders that change what
  // the server measures no longer match what the stored values were measured with. That
  // baseline is recorded by the server with the job, so it survives a reload.
  const criteriaOutgrewExtraction = useMemo(
    () =>
      lastExtractedCriteria !== null && audioCriteriaReachFurther(criteria, lastExtractedCriteria),
    [criteria, lastExtractedCriteria],
  );
  const measuredDials = useMemo(
    () => measuredAudioDials(allJobs ?? [], "audio_duplicates", selectedId),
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

  const drawer = useDrawer("audio-duplicates", []);

  const body = (
    <ShellBody
      shell={shell}
      scroller={scroller}
      icon={Copy}
      search={search}
      onSearch={setSearch}
      registry={audioFields}
      builder={builder}
      error={heavyQ.error ? { error: heavyQ.error, retry: () => void heavyQ.refetch() } : null}
      actions={
        <DuplicateActions
          groups={groups.length}
          clustering={clustering}
          selected={deleteIds.size}
          recoverable={recoverable}
          deleting={deleting}
          onDelete={() => void deleteFiles(deleteIds).then((done) => done && clearDelete())}
          onSuggested={resetDelete}
          onNone={clearDelete}
          options={{
            value: criteriaLine(criteria),
            onOpen: () => drawer.setOpen(true),
            hidden: drawer.docked && drawer.open,
          }}
          run={{
            label: "Find duplicates",
            icon: ScanSearch,
            busyLabel: "Scanning…",
            running: extracting,
            progress,
            disabled: extracting || !selectedId,
            onRun: () => void handleFindDuplicates(),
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
                ? `Results may be incomplete — ${resultsStale ? "files changed" : "criteria now reach further than the last run"}.`
                : "Shared audio was measured with different Sounds alike / Shared for at least settings than the ones set now."
            }
            action="Find duplicates"
            onAction={handleFindDuplicates}
            disabled={extracting}
          />
        )}

        {filesLoading && <ListSkeleton rows={6} />}

        {!filesLoading && files.length > 0 && groups.length === 0 && (extracting || clustering) && (
          <WorkingState
            title="Finding duplicates"
            message="Comparing your library's audio…"
            progress={extracting ? progress : null}
          />
        )}

        {!filesLoading && files.length > 0 && groups.length === 0 && !extracting && !clustering && (
          <EmptyState
            icon={Copy}
            title="No duplicates found"
            description="No files match every enabled criterion. Adjust criteria in Options, or run Find duplicates if shared audio hasn't been measured yet."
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
          catalogue="audio"
          file={playingFile}
          streamUrl={audioFilesApi.streamUrl(playingFile.id)}
          isAudio
          onClose={() => setPlayingFile(null)}
        />
      )}

      <TooltipProvider delayDuration={150}>
        <DrawerPage
          drawer={drawer}
          title="Duplicate criteria"
          description="Files must match on all of these."
          settings={
            <AudioDuplicateCriteriaPanel
              criteria={criteria}
              onChange={setCriteria}
              drawer={drawer}
            />
          }
        >
          <div className="space-y-6">
            <div>
              <PageTitle>Duplicates</PageTitle>
              <p className="text-sm text-muted-foreground mt-1">
                Toggle criteria in Options — matching recomputes instantly. Find duplicates measures
                which tracks share audio, which the Shared audio criterion needs.
              </p>
            </div>

            {body}
          </div>
        </DrawerPage>
      </TooltipProvider>
    </div>
  );
}
