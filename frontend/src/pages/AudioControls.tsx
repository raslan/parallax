import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AudioLines } from "lucide-react";
import { api, qk } from "@/lib/api";
import { getErrorMessage, isConflict, isMissing } from "@/lib/api/client";
import { confirmLine, mixWarning } from "@/lib/audioTracks";
import { audioControlsSource as source } from "@/lib/browseSource";
import { sumSizeOf } from "@/lib/format";
import { clauseSignature } from "@/lib/organizeScroll";
import {
  fileSortDefaultDir,
  folderSortDefaultDir,
  type FileSortKey,
  type FolderSortKey,
} from "@/lib/organizeSort";
import type { ViewMode } from "@/components/DataToolbar";
import { PageTitle } from "@/components/PageTitle";
import { QueryError } from "@/components/QueryError";
import { SelectionBar } from "@/components/SelectionBar";
import { PageSkeleton } from "@/components/Skeletons";
import { WorkingState } from "@/components/WorkingState";
import { ApplyConfirm } from "@/components/audio-controls/ApplyConfirm";
import { AudioControlsBrowser } from "@/components/audio-controls/AudioControlsBrowser";
import { EditTracksSheet } from "@/components/audio-controls/EditTracksSheet";
import { BulkJobProgress } from "@/components/compress/BulkJobProgress";
import { OrganizeFolderPicker } from "@/components/organize/OrganizeFolderPicker";
import { OrganizeRootBar } from "@/components/organize/OrganizeRootBar";
import { GoneState, NoRootState, UnavailableState } from "@/components/organize/OrganizeStates";
import { Button } from "@/components/ui/button";
import { useBulkJob } from "@/hooks/useBulkJob";
import { useConfirm } from "@/hooks/useConfirm";
import { useEditTracks } from "@/hooks/useEditTracks";
import { useGridSize } from "@/hooks/useGridSize";
import { useMultiTrackFiles } from "@/hooks/useMultiTrackFiles";
import { useOrganizeBrowse } from "@/hooks/useOrganizeBrowse";
import { useOrganizeRoot } from "@/hooks/useOrganizeRoot";
import { useScrollParent } from "@/hooks/useScrollParent";
import { useScrollTopOnChange } from "@/hooks/useScrollTopOnChange";
import { useSort } from "@/hooks/useSort";

const CHOOSE_TITLE = "Choose a folder for Audio Controls";

const JOB_LABELS = {
  done: "Audio tracks changed",
  failed: "Changing audio tracks failed",
  running: (file: string) => `Changing: ${file}`,
};

export function AudioControls() {
  const rootState = useOrganizeRoot({ source, onReset: () => list.selection.selectNone() });
  const { rootQ, root, scan, treeReady, unavailable, startScan, saveRoot, setPicking } = rootState;
  const browse = useOrganizeBrowse(root, { treeReady, unavailable }, source);
  const { currentPath, badPath, atRoot, folderQ, fileList, detailsProgress } = browse;
  const [viewMode, setViewMode] = useState<ViewMode>("grid");
  const [cardSize, setCardSize] = useGridSize(240);
  const [scroller, pageRef] = useScrollParent();
  const folderSort = useSort<FolderSortKey>("files", folderSortDefaultDir);
  const fileSort = useSort<FileSortKey>("name", fileSortDefaultDir);
  const list = useMultiTrackFiles({ currentPath, fileList, detailsProgress, sort: fileSort });
  const { actionFiles, selectedPaths, selectNone } = list.selection;
  useScrollTopOnChange(scroller, `${currentPath}|${clauseSignature(list.filters.clauses)}`);

  const { details, forget } = detailsProgress;
  const tracks = useEditTracks(actionFiles, details);
  const queryClient = useQueryClient();
  // Samples are kept while the sheet is open, so reopening a group repeats no search.
  useEffect(() => {
    if (!tracks.open) return;
    return () => queryClient.removeQueries({ queryKey: qk.audioControlsSamples() });
  }, [tracks.open, queryClient]);
  const confirm = useConfirm();
  const bulk = useBulkJob("audio_tracks", (job) => {
    // An edit can leave path, size and mtime as they were, which is what details are cached by.
    const changed = JSON.parse(job.settings ?? "{}") as { video_paths?: string[] };
    forget(changed.video_paths ?? []);
    void queryClient.invalidateQueries({ queryKey: qk.audioControlsFiles() });
    void queryClient.invalidateQueries({ queryKey: qk.audioControlsFolder() });
  });

  const applyTracks = async () => {
    const { groups, edits, changes } = tracks;
    const lines = groups.map((g) => confirmLine(g, edits[g.id]!)).filter(Boolean);
    const warnings = groups.map((g) => mixWarning(g, edits[g.id]!)).filter(Boolean);
    const confirmed = await confirm({
      title: "Change audio tracks?",
      description: <ApplyConfirm lines={lines} warnings={warnings} />,
      confirmText: "Apply changes",
      destructive: changes.some((c) => c.remove.length > 0 || c.combine.length > 0),
    });
    if (!confirmed) return;
    tracks.setError(null);
    await bulk.launch(async () => {
      try {
        const started = await api.applyAudioControls(changes);
        tracks.close();
        // Changed files drop out while their details are read again, which would half-keep it.
        selectNone();
        return started;
      } catch (e) {
        tracks.setError(getErrorMessage(e));
        throw e;
      }
    });
  };

  const picker = (
    <OrganizeFolderPicker
      title={CHOOSE_TITLE}
      open={rootState.picking}
      onOpenChange={setPicking}
      onSelect={saveRoot.mutate}
    />
  );

  const header = (
    <div>
      <PageTitle>Audio Controls</PageTitle>
      <p className="mt-1 text-sm text-muted-foreground">
        Change, remove and combine the audio tracks of videos in a folder.
      </p>
    </div>
  );

  if (rootQ.isPending) return <PageSkeleton />;

  if (rootQ.isError && !isConflict(rootQ.error)) {
    return (
      <div className="space-y-6 p-4 md:p-8">
        {header}
        <QueryError error={rootQ.error} onRetry={() => void rootQ.refetch()} />
      </div>
    );
  }

  if (!root) {
    return (
      <div className="space-y-6 p-4 md:p-8">
        {header}
        <NoRootState
          title={CHOOSE_TITLE}
          description="Pick any folder and Audio Controls will map it, so you can browse to the videos that have more than one audio track."
          onChoose={() => setPicking(true)}
        />
        {picker}
      </div>
    );
  }

  const gone =
    badPath ||
    (folderQ.isError && !atRoot && (isMissing(folderQ.error) || isConflict(folderQ.error)));

  return (
    <div ref={pageRef} className="animate-fade-in space-y-6 p-4 md:p-8">
      {header}
      <OrganizeRootBar
        label="Audio folder"
        changeHint="Pick a different folder"
        root={root}
        scan={scan}
        busy={saveRoot.isPending || startScan.isPending}
        onChangeFolder={() => setPicking(true)}
        onRescan={() => startScan.mutate(true)}
      />

      <BulkJobProgress job={bulk} labels={JOB_LABELS} />

      {unavailable ? (
        <UnavailableState onChangeFolder={() => setPicking(true)} />
      ) : scan?.status === "error" ? (
        <QueryError
          title="The scan failed"
          error="Audio Controls could not finish reading this folder."
          onRetry={() => startScan.mutate(true)}
        />
      ) : gone ? (
        <GoneState />
      ) : folderQ.isError ? (
        <QueryError error={folderQ.error} onRetry={() => void folderQ.refetch()} />
      ) : treeReady ? (
        <AudioControlsBrowser
          browse={browse}
          list={list}
          folderSort={folderSort}
          fileSort={fileSort}
          viewMode={viewMode}
          onViewMode={setViewMode}
          cardSize={cardSize}
          onCardSize={setCardSize}
          scroller={scroller}
        />
      ) : (
        <WorkingState
          title="Mapping your folder"
          message="Counting files and folders. This only takes a moment."
          progress={null}
        />
      )}
      <SelectionBar
        count={actionFiles.length}
        bytes={sumSizeOf(actionFiles, selectedPaths, (f) => f.path)}
        onClear={selectNone}
      >
        <Button size="sm" onClick={tracks.show}>
          <AudioLines className="mr-2 h-4 w-4" />
          Edit tracks
        </Button>
      </SelectionBar>
      <EditTracksSheet
        tracks={tracks}
        files={actionFiles.length}
        running={bulk.isRunning}
        starting={bulk.starting}
        onApply={() => void applyTracks()}
      />
      {picker}
    </div>
  );
}
