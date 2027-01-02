import { useCallback, useEffect, useState } from "react";
import { useSelection } from "@/hooks/useSelection";
import type { SortDir } from "@/components/FileSelectGrid";
import { VIDEO_SORTS, type FileSort } from "@/lib/fileSort";
import { syncOrder } from "@/lib/spliceOrder";
import type { VideoFile } from "@/types/file";

const KEY = "parallax-splice";

export interface MergeDraft {
  library: number | null;
  step: number;
  /** The picked files, in the order they are merged. */
  order: number[];
  /** Each picked file's path: a removed library's ids are given out again to other files. */
  paths: Record<number, string>;
  /** Null: the order was made by hand. */
  sortMode: FileSort | null;
  sortDir: SortDir;
  /** Null: the name is guessed from the files. */
  name: string | null;
  outputDir: string | null;
  chapters: boolean;
  codec: string;
  crf: number | null;
  speed: string;
  referenceId: number | null;
  forceCpu: boolean;
  audioPicks: Record<number, number>;
  keepSubtitles: boolean;
}

const NEW_DRAFT: MergeDraft = {
  library: null,
  step: 0,
  order: [],
  paths: {},
  sortMode: null,
  sortDir: "asc",
  name: null,
  outputDir: null,
  chapters: true,
  codec: "h264",
  crf: null,
  speed: "medium",
  referenceId: null,
  forceCpu: false,
  audioPicks: {},
  keepSubtitles: false,
};

const isNumber = (v: unknown): v is number => Number.isFinite(v);
const isText = (v: unknown): v is string => typeof v === "string";
const isFlag = (v: unknown): v is boolean => typeof v === "boolean";
const isSort = (v: unknown): v is FileSort => VIDEO_SORTS.some((s) => s.value === v);
const isDir = (v: unknown): v is SortDir => v === "asc" || v === "desc";
const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

function or<T, F>(value: unknown, is: (v: unknown) => v is T, fallback: F): T | F {
  return is(value) ? value : fallback;
}

/** The entries of a stored map that are of the right type. */
function mapOf<T>(value: unknown, is: (v: unknown) => v is T): Record<number, T> {
  if (!isObject(value)) return {};
  return Object.fromEntries(Object.entries(value).filter((e): e is [string, T] => is(e[1])));
}

function read(): MergeDraft {
  let stored: unknown;
  try {
    stored = JSON.parse(sessionStorage.getItem(KEY) ?? "null");
  } catch {
    return NEW_DRAFT;
  }
  if (!isObject(stored)) return NEW_DRAFT;
  const paths = mapOf(stored.paths, isText);
  const order: unknown[] = Array.isArray(stored.order) ? stored.order : [];
  return {
    library: or(stored.library, isNumber, null),
    step: stored.step === 1 || stored.step === 2 ? stored.step : 0,
    order: order.filter((id): id is number => isNumber(id) && paths[id] !== undefined),
    paths,
    sortMode: or(stored.sortMode, isSort, null),
    // An older draft says `reverse` instead.
    sortDir: or(stored.sortDir, isDir, stored.reverse === true ? "desc" : "asc"),
    name: or(stored.name, isText, null),
    outputDir: or(stored.outputDir, isText, null),
    chapters: or(stored.chapters, isFlag, NEW_DRAFT.chapters),
    codec: or(stored.codec, isText, NEW_DRAFT.codec),
    crf: or(stored.crf, isNumber, null),
    speed: or(stored.speed, isText, NEW_DRAFT.speed),
    referenceId: or(stored.referenceId, isNumber, null),
    forceCpu: or(stored.forceCpu, isFlag, NEW_DRAFT.forceCpu),
    audioPicks: mapOf(stored.audioPicks, isNumber),
    keepSubtitles: or(stored.keepSubtitles, isFlag, NEW_DRAFT.keepSubtitles),
  };
}

function write(draft: MergeDraft) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(draft));
  } catch {
    // storage unavailable: the draft lasts until the page is left
  }
}

/** What a started merge used up; how to encode stays for the next one. */
const USED = {
  step: 0,
  order: [],
  paths: {},
  name: null,
  outputDir: null,
  referenceId: null,
  audioPicks: {},
} satisfies Partial<MergeDraft>;

/**
 * The merge being arranged, kept until the tab closes, with the selection that holds its files.
 * `byId` is the open library's files, for where a newly picked one goes.
 */
export function useMergeDraft(libraryId: number | null, byId: Map<number, VideoFile>) {
  const selection = useSelection();
  const { selected, setSelected, selectNone } = selection;
  const [draft, setDraft] = useState(read);
  const [restored, setRestored] = useState(false);
  const patch = useCallback(
    (change: Partial<MergeDraft> | ((d: MergeDraft) => Partial<MergeDraft>)) =>
      setDraft((d) => ({ ...d, ...(typeof change === "function" ? change(d) : change) })),
    [],
  );

  if (!restored) {
    setRestored(true);
    setSelected(new Set(draft.order));
  } else if (libraryId !== null && libraryId !== draft.library) {
    // A merge is of one library: opening another starts a new one.
    if (draft.library === null) patch({ library: libraryId });
    else {
      selectNone();
      patch({ ...USED, library: libraryId, name: draft.name });
    }
  } else {
    const order = syncOrder(draft.order, selected, byId);
    const unnoted = order.flatMap((id) => {
      const file = draft.paths[id] === undefined ? byId.get(id) : undefined;
      return file ? [[id, file.path] as const] : [];
    });
    const moved = order.some((id, i) => id !== draft.order[i]);
    if (moved || order.length !== draft.order.length || unnoted.length > 0) {
      const gone = draft.referenceId !== null && !selected.has(draft.referenceId);
      const before = new Set(draft.order);
      const grew = order.some((id) => !before.has(id));
      patch({
        order,
        paths: { ...draft.paths, ...Object.fromEntries(unnoted) },
        ...(gone && { referenceId: null }),
        // New files go to the end, so the list is no longer in the order of its sort.
        ...(grew && { sortMode: null }),
      });
    }
  }

  useEffect(() => write(draft), [draft]);

  /** Written at once too: the page may already be left when the merge starts. */
  const clearUsed = () => {
    write({ ...read(), ...USED });
    selectNone();
    patch(USED);
  };

  return { draft, patch, selection, clearUsed };
}
