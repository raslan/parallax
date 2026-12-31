import { useEffect, useMemo, useRef, useState } from "react";
import { keepPreviousData, skipToken, useQuery } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, Loader2, Merge } from "lucide-react";
import { ActionRow } from "@/components/ActionRow";
import { StickyRow } from "@/components/browse/StickyRow";
import { ColHeader, FileListHeader } from "@/components/FileSelectGrid";
import { PageJobNotes } from "@/components/jobs/PageJobNotes";
import { StepBar } from "@/components/StepBar";
import { TapHint } from "@/components/TapHint";
import { Button } from "@/components/ui/button";
import { VideoPlayerModal } from "@/components/VideoPlayerModal";
import { useBusyIds } from "@/hooks/useBusyIds";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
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
import { canRetryCpu } from "@/lib/retryCpu";
import { defaultOutputName, moveById, sortOrder } from "@/lib/spliceOrder";
import { videoFields } from "@/lib/videoFields";
import { catalogueToVideoFile } from "@/lib/videoFile";
import { videoSortValue } from "@/lib/videoRows";
import type { VideoFile } from "@/types/file";
import { ArrangeStep } from "./ArrangeStep";
import { OptionsStep } from "./OptionsStep";
import { PickStep } from "./PickStep";

const STEPS = ["Pick", "Arrange", "Options"];

export function MergeTab() {
  const [scroller, pageRef] = useScrollParent();
  const { builder, search, setSearch } = useShellPlace("video", videoFields);
  const { evaluate } = builder;
  const { shell, libraryId, files } = useShellVideoFiles();

  // A merge can hold files from several folders, so it reads the whole library, not the open one.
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
  const { sortMode, reverse, chapters, codec, speed, forceCpu, keepSubtitles } = draft;
  const { outputDir, audioPicks, referenceId } = draft;

  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [gridSize, setGridSize] = useGridSize(200);
  const sort = useShellSort("video", VIDEO_SORTS);
  const { sortKey, sortDir } = sort;
  const [playingFile, setPlayingFile] = useState<VideoFile | null>(null);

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

  // A pick that a filter or the name box hides, or that left the library, stops being picked.
  // Being in another folder does not.
  const keptIds = useMemo(
    () =>
      allFiles &&
      searchByName(
        allFiles.filter((f) => evaluate(f)),
        search,
      ).map((f) => f.id),
    [allFiles, evaluate, search],
  );
  useEffect(() => {
    if (!keptIds) return;
    const keep = new Set(keptIds);
    setSelected((prev) => {
      const next = new Set([...prev].filter((id) => keep.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [setSelected, keptIds, selected]);

  // Drag-to-select replaces the picks in view only; `selection`'s own would drop the other folders.
  const marqueeBase = useRef<ReadonlySet<number>>(new Set());
  const marqueeProps = {
    onMarqueeStart: (additive: boolean) => {
      const inView = new Set(visibleIds);
      marqueeBase.current = new Set([...selected].filter((id) => additive || !inView.has(id)));
    },
    onMarquee: (keys: readonly (string | number)[]) =>
      setSelected(new Set([...marqueeBase.current, ...(keys as readonly number[])])),
  };
  const busy = useBusyIds("video");
  const mode = useSelectMode({ ...selection, marqueeProps }, { always: true, busy });

  const orderedFiles = useMemo(
    () => draft.order.map((id) => byId.get(id)).filter((f): f is VideoFile => !!f),
    [draft.order, byId],
  );
  const ids = orderedFiles.map((f) => f.id);
  const ready = allFiles !== null && draft.library === libraryId;
  if (ready && draft.step > 0 && ids.length < 2) patch({ step: 0 });
  const step = ready ? draft.step : 0;
  useScrollTopOnChange(step > 0 ? scroller : null, String(step));
  const setStep = (next: number) => patch({ step: next });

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
  // Each preflight ffprobes every selected file, so don't fire one per keystroke.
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
    <>
      <PageJobNotes jobs={jobs} />
      {jobs.failed.some(canRetryCpu) && <p>The GPU encoder failed. Your files are untouched.</p>}
    </>
  );
  const picked = {
    count: ids.length,
    bytes: sumSizeOf(orderedFiles, selected),
    notice,
  };
  const tooFew = ids.length < 2 ? "Select at least two files" : undefined;
  const free = visibleIds.filter((id) => !busy.has(id));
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

      <StepBar
        steps={STEPS}
        current={step}
        reachable={ids.length < 2 ? 0 : merging ? step : 2}
        onStep={setStep}
      />

      {step === 0 ? (
        <PickStep
          items={draft.step > 0 && !ready ? null : filteredFiles}
          total={files?.length ?? 0}
          shell={shell}
          scroller={scroller}
          layout={{ mode: viewMode, onMode: setViewMode, size: gridSize, onSize: setGridSize }}
          sort={sort.control}
          search={search}
          onSearch={setSearch}
          registry={videoFields}
          builder={builder}
          actions={
            <ActionRow
              {...picked}
              selecting={mode.selecting}
              onAll={() => mode.pick([...new Set([...selected, ...visibleIds])])}
              onNone={selectNone}
              allDisabled={free.every((id) => selected.has(id))}
            >
              <TapHint content={tooFew}>
                <Button
                  size="sm"
                  onClick={() => setStep(1)}
                  disabled={ids.length < 2 || merging}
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
            <ActionRow {...picked} selecting={false}>
              {step === 1 ? (
                <Button size="sm" onClick={() => setStep(2)} className="pointer-coarse:h-11">
                  Next: Options
                  <ArrowRight className="h-4 w-4" />
                </Button>
              ) : (
                <Button
                  size="sm"
                  onClick={() => void handleMerge()}
                  disabled={!canMerge}
                  className="pointer-coarse:h-11"
                >
                  {jobs.starting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Merge className="h-4 w-4" />
                  )}
                  Merge {ids.length} files
                </Button>
              )}
            </ActionRow>
          </StickyRow>
          <div className="max-w-2xl space-y-4">
            {step === 1 ? (
              <ArrangeStep
                files={orderedFiles}
                preflight={preflight}
                preflightError={preflightError}
                referenceId={activeReferenceId}
                onReferenceChange={(id) => patch({ referenceId: id })}
                sortMode={sortMode}
                reverse={reverse}
                onSort={(mode) =>
                  patch((d) => ({
                    sortMode: mode,
                    order: sortOrder(d.order, byId, mode, d.reverse),
                  }))
                }
                onReverse={() =>
                  patch((d) => ({ reverse: !d.reverse, order: [...d.order].reverse() }))
                }
                onReorder={(from, to) => {
                  const fromId = ids[from];
                  const toId = ids[to];
                  if (fromId === undefined || toId === undefined) return;
                  patch((d) => ({ sortMode: null, order: moveById(d.order, fromId, toId) }));
                }}
                onRemove={(id) => setSelected((prev) => new Set([...prev].filter((i) => i !== id)))}
                outputDir={outputDir}
                onOutputDirChange={(path) => patch({ outputDir: path })}
                audioPicks={audioPicks}
                onPickAudio={(id, ordinal) =>
                  patch((d) => ({ audioPicks: { ...d.audioPicks, [id]: ordinal } }))
                }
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
