import { useEffect, useMemo, useRef, useState } from "react";
import { keepPreviousData, skipToken, useQuery } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, Loader2, Merge } from "lucide-react";
import { ActionRow } from "@/components/ActionRow";
import { StickyRow } from "@/components/browse/StickyRow";
import { ColHeader, FileListHeader, type SortDir } from "@/components/FileSelectGrid";
import { PageJobNotes } from "@/components/jobs/PageJobNotes";
import { SmartSelectDialog } from "@/components/SmartSelectDialog";
import { StepBar } from "@/components/StepBar";
import { spliceSteps } from "@/lib/spliceSteps";
import { TapHint } from "@/components/TapHint";
import { Button } from "@/components/ui/button";
import { VideoPlayerModal } from "@/components/VideoPlayerModal";
import { useBusyIds } from "@/hooks/useBusyIds";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { useFindFile } from "@/hooks/useFindFile";
import { useGridSize } from "@/hooks/useGridSize";
import { useLiveCatalogue } from "@/hooks/useLiveCatalogue";
import { useMergeDraft } from "@/hooks/useMergeDraft";
import { usePageJobs } from "@/hooks/usePageJobs";
import { useScrollParent } from "@/hooks/useScrollParent";
import { useScrollTopOnChange } from "@/hooks/useScrollTopOnChange";
import { useSelectionOrder } from "@/hooks/useSelection";
import { useSelectMode } from "@/hooks/useSelectMode";
import { useShellVideoFiles } from "@/hooks/useShellFiles";
import { useShellPlace } from "@/hooks/useShellPlace";
import { useShellSort } from "@/hooks/useSort";
import { useUndoJobFile } from "@/hooks/useUndoJobFile";
import { api, compressApi, observatoryApi, qk, spliceApi } from "@/lib/api";
import { getErrorMessage } from "@/lib/api/client";
import { searchByName, sortByValue } from "@/lib/fileRows";
import { VIDEO_SORTS, type FileSort } from "@/lib/fileSort";
import { sumSizeOf } from "@/lib/format";
import {
  defaultOutputName,
  firstSortDir,
  moveFile,
  sortOrder,
  type MoveTo,
} from "@/lib/spliceOrder";
import { videoFields } from "@/lib/videoFields";
import { catalogueToVideoFile } from "@/lib/videoFile";
import { videoSortValue } from "@/lib/videoRows";
import type { VideoFile } from "@/types/file";
import { ArrangeStep } from "./ArrangeStep";
import { FindFile } from "./FindFile";
import { OptionsStep } from "./OptionsStep";
import { PickStep } from "./PickStep";

export function MergeTab() {
  const [scroller, pageRef] = useScrollParent();
  const { builder, search, setSearch } = useShellPlace("video", videoFields);
  const { evaluate } = builder;
  const { shell, libraryId, files } = useShellVideoFiles();

  // The whole library: a kept merge may hold files that the open folder does not show.
  const folderId = shell.browse.library;
  const favoritesQ = useQuery({
    queryKey: qk.observatory.data(folderId),
    queryFn: folderId === null ? skipToken : () => observatoryApi.data(folderId),
  });
  const rows = shell.browse.catalogue.data;
  const { root } = shell;
  const allFiles = useMemo(() => {
    // `files` waits for the favorites: unknown is not "none".
    if (!files || !rows || root === undefined) return null;
    const starred = new Set(favoritesQ.data?.favorites.map((f) => f.path));
    return rows.map((r) => catalogueToVideoFile(r, root, undefined, starred.has(r.rel_path)));
  }, [files, rows, root, favoritesQ.data]);
  const byId = useMemo(() => new Map((allFiles ?? []).map((f) => [f.id, f])), [allFiles]);

  const { draft, patch, selection, clearUsed } = useMergeDraft(libraryId, byId);
  const { selected, setSelected, selectNone } = selection;
  const { sortMode, chapters, codec, speed, forceCpu, keepSubtitles } = draft;
  const { outputDir, audioPicks, referenceId } = draft;

  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [gridSize, setGridSize] = useGridSize(200);
  const sort = useShellSort("video", VIDEO_SORTS);
  const { sortKey, sortDir } = sort;
  const [playingFile, setPlayingFile] = useState<VideoFile | null>(null);
  const [smartOpen, setSmartOpen] = useState(false);

  // A file added, removed or changed in the open library: read its rows again.
  useLiveCatalogue("video", libraryId);

  const filteredFiles = useMemo(
    () =>
      files
        ? searchByName(
            sortByValue(files, (f) => videoSortValue(f, sortKey), sortDir).filter((f) =>
              evaluate(f),
            ),
            search,
          )
        : null,
    [files, sortKey, sortDir, evaluate, search],
  );
  const visibleIds = useMemo(() => (filteredFiles ?? []).map((f) => f.id), [filteredFiles]);
  useSelectionOrder(selection.setOrder, visibleIds);

  const ready = allFiles !== null && draft.library === libraryId;

  // A file that left the library drops out, with what was chosen for it. So does a pick whose id
  // the database has since given to another file.
  useEffect(() => {
    if (!ready) return;
    const stale = new Set(
      Object.entries(draft.paths)
        .filter(([id, path]) => byId.get(Number(id))?.path !== path)
        .map(([id]) => Number(id)),
    );
    if (stale.size === 0) return;
    const rest = <T,>(map: Record<number, T>) =>
      Object.fromEntries(Object.entries(map).filter(([id]) => !stale.has(Number(id))));
    setSelected((prev) => new Set([...prev].filter((id) => !stale.has(id))));
    patch((d) => ({
      paths: rest(d.paths),
      audioPicks: rest(d.audioPicks),
      referenceId: d.referenceId !== null && stale.has(d.referenceId) ? null : d.referenceId,
    }));
  }, [setSelected, patch, ready, draft.paths, byId]);

  // The one rule for what is unpicked: what a folder, scope, filter or name change made here hides.
  // Against what was last shown, so coming back to a kept merge takes nothing out of it.
  const onLibraryList = shell.folders !== undefined && folderId === null;
  const shownIds = filteredFiles || onLibraryList ? visibleIds : null;
  const lastShown = useRef<number[] | null>(null);
  useEffect(() => {
    if (!shownIds) return;
    const now = new Set(shownIds);
    const hidden = new Set(lastShown.current?.filter((id) => !now.has(id)));
    lastShown.current = shownIds;
    if (hidden.size === 0) return;
    setSelected((prev) => new Set([...prev].filter((id) => !hidden.has(id))));
  }, [setSelected, shownIds]);

  // Picks a kept merge holds that are not shown here: only None takes those out.
  const shown = new Set(visibleIds);
  const outOfView = [...selected].filter((id) => !shown.has(id));
  const marqueeBase = useRef<ReadonlySet<number>>(new Set());
  const marqueeProps = {
    onMarqueeStart: (additive: boolean) => {
      marqueeBase.current = new Set(additive ? selected : outOfView);
    },
    onMarquee: (keys: readonly (string | number)[]) =>
      setSelected(new Set([...marqueeBase.current, ...(keys as readonly number[])])),
  };
  const busy = useBusyIds("video");
  const mode = useSelectMode({ ...selection, marqueeProps }, { always: true, busy });
  const pickShown = (found: number[]) => mode.pick([...outOfView, ...found]);

  const orderedFiles = useMemo(
    () => draft.order.map((id) => byId.get(id)).filter((f): f is VideoFile => !!f),
    [draft.order, byId],
  );
  const ids = orderedFiles.map((f) => f.id);
  const sortMerge = (key: FileSort, dir: SortDir) =>
    patch((d) => ({ sortMode: key, sortDir: dir, order: sortOrder(d.order, byId, key, dir) }));
  // The same functions on every render, or each one redraws every row of a long list.
  const rowActions = useMemo(
    () => ({
      onMove: (id: number, to: MoveTo) =>
        patch((d) => ({ sortMode: null, order: moveFile(d.order, byId, id, to) })),
      onRemove: (id: number) =>
        setSelected((prev) => new Set([...prev].filter((other) => other !== id))),
      onReferenceChange: (id: number) => patch({ referenceId: id }),
      onPickAudio: (id: number, ordinal: number) =>
        patch((d) => ({ audioPicks: { ...d.audioPicks, [id]: ordinal } })),
    }),
    [patch, setSelected, byId],
  );
  if (ready && draft.step > 0 && ids.length < 2) patch({ step: 0 });
  const step = ready ? draft.step : 0;
  useScrollTopOnChange(step > 0 ? scroller : null, String(step));
  const find = useFindFile(orderedFiles, (id) =>
    scroller?.querySelector(`[data-merge-row="${id}"]`)?.scrollIntoView({ block: "center" }),
  );
  const setStep = (next: number) => {
    find.clear();
    patch({ step: next });
  };

  // A reference whose file left the merge falls back to the first.
  const activeReferenceId = referenceId != null && ids.includes(referenceId) ? referenceId : null;
  // Only the picks of files still in the merge.
  const picks = Object.fromEntries(
    ids.flatMap((id) => (audioPicks[id] === undefined ? [] : [[id, audioPicks[id]]])),
  );

  const { data: codecs = [] } = useQuery({
    queryKey: qk.compressCodecs(),
    queryFn: () => compressApi.codecs(),
  });
  const codecInfo = codecs.find((c) => c.id === codec);
  const crf = draft.crf ?? codecInfo?.default_crf ?? 23;

  const effectiveName = draft.name ?? defaultOutputName(orderedFiles);
  // Each preflight looks at every selected file on disk, so don't fire one per keystroke.
  const settledName = useDebouncedValue(effectiveName.trim(), 400);
  const nameSettling = settledName !== effectiveName.trim();

  const {
    data: preflight,
    isFetching: preflightLoading,
    error: preflightErr,
  } = useQuery({
    queryKey: qk.splicePreflight(ids, {
      referenceId: activeReferenceId,
      name: settledName,
      codec,
      outputDir,
      audioTracks: picks,
      subtitles: keepSubtitles,
    }),
    queryFn: () =>
      spliceApi.preflight({
        file_ids: ids,
        audio_tracks: picks,
        subtitles: keepSubtitles,
        reference_file_id: activeReferenceId,
        output_name: settledName || null,
        output_dir: outputDir,
        codec,
      }),
    enabled: step > 0 && ids.length >= 2,
    placeholderData: keepPreviousData,
    retry: false,
  });
  const preflightError = preflightErr ? getErrorMessage(preflightErr) : null;

  const jobs = usePageJobs("splice_merge");
  // A merge running from before this visit is picked up, and a second one waits for it.
  const { data: allJobs = [] } = useQuery({
    queryKey: qk.jobs(),
    queryFn: () => api.getJobs(),
    refetchOnMount: "always",
  });
  const merging = allJobs.some(
    (j) => j.type === "splice_merge" && (j.status === "running" || j.status === "pending"),
  );
  const waiting = merging ? "A merge is already running" : undefined;
  const undo = useUndoJobFile("video");

  const canMerge =
    !!preflight &&
    !preflightError &&
    !preflight.name_conflict &&
    effectiveName.trim().length > 0 &&
    !jobs.starting &&
    !preflightLoading &&
    !nameSettling &&
    !merging &&
    ids.length >= 2;

  const handleMerge = async () => {
    if (!preflight) return;
    const started = await jobs.queue(() =>
      spliceApi.merge({
        file_ids: ids,
        output_name: effectiveName.trim(),
        output_dir: outputDir,
        chapters,
        audio_tracks: picks,
        subtitles: keepSubtitles,
        reencode:
          preflight.verdict === "reencode"
            ? {
                codec,
                crf,
                speed,
                reference_file_id: preflight.reference_file_id,
                force_cpu: forceCpu,
              }
            : null,
      }),
    );
    if (started) clearUsed();
  };

  const sortHeader = (label: string, key: FileSort, className: string) => (
    <ColHeader
      label={label}
      sortKey={key}
      current={sortKey}
      dir={sortDir}
      onSort={sort.toggleSort}
      className={className}
    />
  );
  const listHeader = (
    <FileListHeader className="py-1.5 border-b border-border/30 bg-muted/20">
      {sortHeader("Filename", "name", "flex-1")}
      {sortHeader("Codec", "codec", "w-14 justify-end shrink-0")}
      {sortHeader("Duration", "duration", "w-14 justify-end shrink-0")}
      {sortHeader("Size", "size", "w-16 justify-end shrink-0")}
    </FileListHeader>
  );

  const notice = (
    <PageJobNotes jobs={jobs} retryText="The GPU encoder failed. Your files are untouched." />
  );
  // Until the files are in, the draft is all there is to count, and picking would empty it.
  const count = ready ? ids.length : draft.order.length;
  const picked = {
    count,
    bytes: sumSizeOf(orderedFiles, selected),
    notice,
  };
  const tooFew = count < 2 ? "Select at least two files" : undefined;
  const checked = step > 0 && !preflightError ? preflight : undefined;
  const steps = spliceSteps({
    count,
    seconds: orderedFiles.reduce<number | null>(
      (sum, f) => (sum === null || f.duration === null ? null : sum + f.duration),
      0,
    ),
    verdict: checked?.verdict ?? null,
    output: checked ? `${effectiveName}${checked.output_ext}` : null,
  });
  const freeFiles = (filteredFiles ?? []).filter((f) => !busy.has(f.id));
  const placeOf = new Map(ids.map((id, i) => [id, i + 1]));

  return (
    <div ref={pageRef} className="flex flex-col gap-6">
      {playingFile && (
        <VideoPlayerModal
          catalogue="video"
          file={playingFile}
          streamUrl={api.streamUrl(playingFile.id)}
          subtitleTracksUrl={api.subtitleTracksUrl(playingFile.id)}
          onClose={() => setPlayingFile(null)}
        />
      )}

      <p className="text-sm text-muted-foreground">
        Join videos into one new file, in the order you choose. Originals are moved to{" "}
        <code className="font-mono text-xs">_originals/</code>.
      </p>

      <SmartSelectDialog
        open={smartOpen}
        onOpenChange={setSmartOpen}
        options={[]}
        rows={freeFiles}
        registry={videoFields}
        hasSelection={ids.length > 0}
        onSelect={(found, add) => (add ? mode.pick([...selected, ...found]) : pickShown(found))}
      />

      <StepBar steps={steps} current={step} reachable={ids.length < 2 ? 0 : 2} onStep={setStep} />

      {step === 0 ? (
        <PickStep
          items={draft.step > 0 && !ready ? null : filteredFiles}
          total={files?.length ?? 0}
          shell={shell}
          scroller={scroller}
          layout={{ mode: viewMode, onMode: setViewMode, size: gridSize, onSize: setGridSize }}
          cardKind="video"
          sort={sort.control}
          search={search}
          onSearch={setSearch}
          registry={videoFields}
          builder={builder}
          actions={
            <ActionRow
              {...picked}
              selecting={mode.selecting}
              {...(ready && {
                onAll: () => pickShown(visibleIds),
                onNone: selectNone,
                onInvert: () => pickShown(visibleIds.filter((id) => !selected.has(id))),
                onSmart: () => setSmartOpen(true),
              })}
              allDisabled={freeFiles.every((f) => selected.has(f.id))}
            >
              <TapHint content={tooFew}>
                <Button
                  size="sm"
                  onClick={() => setStep(1)}
                  disabled={!ready || count < 2}
                  title={tooFew}
                  className="pointer-coarse:h-11"
                >
                  Next: Arrange
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </TapHint>
            </ActionRow>
          }
          browser={{
            viewMode,
            cardSize: gridSize,
            scrollElement: scroller,
            selected,
            selecting: mode.selecting,
            jobs: { onUndo: undo },
            place: (f) => placeOf.get(f.id),
            onToggle: mode.toggle,
            onPlay: setPlayingFile,
            marquee: mode.marqueeProps,
            listHeader,
          }}
        />
      ) : (
        <div className="space-y-4">
          <StickyRow>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setStep(step - 1)}
              className="shrink-0 pointer-coarse:h-11"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back
            </Button>
            {step === 1 && <FindFile {...find.box} />}
            <ActionRow {...picked} selecting={false}>
              {step === 1 ? (
                <Button size="sm" onClick={() => setStep(2)} className="pointer-coarse:h-11">
                  Next: Options
                  <ArrowRight className="h-4 w-4" />
                </Button>
              ) : (
                <TapHint content={waiting}>
                  <Button
                    size="sm"
                    onClick={() => void handleMerge()}
                    disabled={!canMerge}
                    title={waiting}
                    className="pointer-coarse:h-11"
                  >
                    {jobs.starting ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Merge className="h-4 w-4" />
                    )}
                    Merge {ids.length} files
                  </Button>
                </TapHint>
              )}
            </ActionRow>
          </StickyRow>
          <div className="max-w-2xl space-y-4">
            {step === 1 ? (
              <ArrangeStep
                files={orderedFiles}
                foundId={find.foundId}
                preflight={preflight}
                preflightError={preflightError}
                referenceId={activeReferenceId}
                sortMode={sortMode}
                sortDir={draft.sortDir}
                onSort={(key) => sortMerge(key, firstSortDir(key))}
                onSortDir={() => {
                  if (sortMode) sortMerge(sortMode, draft.sortDir === "asc" ? "desc" : "asc");
                }}
                onReverse={() => patch((d) => ({ order: [...d.order].reverse() }))}
                {...rowActions}
                outputDir={outputDir}
                onOutputDirChange={(path) => patch({ outputDir: path })}
                audioPicks={audioPicks}
              />
            ) : (
              <OptionsStep
                preflight={preflight}
                preflightError={preflightError}
                codecs={codecs}
                outputName={effectiveName}
                onOutputNameChange={(name) => patch({ name })}
                chapters={chapters}
                onChaptersChange={(v) => patch({ chapters: v })}
                codec={codec}
                onCodecChange={(v) => patch({ codec: v, crf: null })}
                crf={crf}
                onCrfChange={(v) => patch({ crf: v })}
                speed={speed}
                onSpeedChange={(v) => patch({ speed: v })}
                forceCpu={forceCpu}
                onForceCpuChange={(v) => patch({ forceCpu: v })}
                outputDir={outputDir}
                onOutputDirChange={(path) => patch({ outputDir: path })}
                keepSubtitles={keepSubtitles}
                onKeepSubtitlesChange={(v) => patch({ keepSubtitles: v })}
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
