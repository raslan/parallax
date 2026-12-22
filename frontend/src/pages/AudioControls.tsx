import { useState } from "react";
import { isConflict, isMissing } from "@/lib/api/client";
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
import { AudioControlsBrowser } from "@/components/audio-controls/AudioControlsBrowser";
import { OrganizeFolderPicker } from "@/components/organize/OrganizeFolderPicker";
import { OrganizeRootBar } from "@/components/organize/OrganizeRootBar";
import { GoneState, NoRootState, UnavailableState } from "@/components/organize/OrganizeStates";
import { useGridSize } from "@/hooks/useGridSize";
import { useMultiTrackFiles } from "@/hooks/useMultiTrackFiles";
import { useOrganizeBrowse } from "@/hooks/useOrganizeBrowse";
import { useOrganizeRoot } from "@/hooks/useOrganizeRoot";
import { useScrollParent } from "@/hooks/useScrollParent";
import { useScrollTopOnChange } from "@/hooks/useScrollTopOnChange";
import { useSort } from "@/hooks/useSort";

const CHOOSE_TITLE = "Choose a folder for Audio Controls";

export function AudioControls() {
  const rootState = useOrganizeRoot({ source, onReset: () => list.selection.selectNone() });
  const { rootQ, root, scan, scanDone, unavailable, startScan, saveRoot, setPicking } = rootState;
  const browse = useOrganizeBrowse(root, { scanDone, unavailable }, source);
  const { currentPath, badPath, atRoot, folderQ, fileList, detailsProgress } = browse;
  const [viewMode, setViewMode] = useState<ViewMode>("grid");
  const [cardSize, setCardSize] = useGridSize(240);
  const [scroller, pageRef] = useScrollParent();
  const folderSort = useSort<FolderSortKey>("files", folderSortDefaultDir);
  const fileSort = useSort<FileSortKey>("name", fileSortDefaultDir);
  const list = useMultiTrackFiles({ currentPath, fileList, detailsProgress, sort: fileSort });
  const { actionFiles, selectedPaths, selectNone } = list.selection;
  useScrollTopOnChange(scroller, `${currentPath}|${clauseSignature(list.filters.clauses)}`);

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
      ) : scanDone ? (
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
        {null}
      </SelectionBar>
      {picker}
    </div>
  );
}
