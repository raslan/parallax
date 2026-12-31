import { useCallback, useEffect, useState } from "react";
import { useSelection } from "@/hooks/useSelection";
import { syncOrder, type SortMode } from "@/lib/spliceOrder";
import type { VideoFile } from "@/types/file";

const KEY = "parallax-splice";

export interface MergeDraft {
  library: number | null;
  step: number;
  /** The picked files, in the order they are merged. */
  order: number[];
  sortMode: SortMode | null;
  reverse: boolean;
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
  sortMode: null,
  reverse: false,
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

function read(): MergeDraft {
  try {
    const stored = JSON.parse(sessionStorage.getItem(KEY) ?? "{}") as Partial<MergeDraft>;
    return { ...NEW_DRAFT, ...stored };
  } catch {
    return NEW_DRAFT;
  }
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
      const cleared = { step: 0, order: [], referenceId: null, outputDir: null, audioPicks: {} };
      patch({ library: libraryId, ...cleared });
    }
  } else {
    const order = syncOrder(draft.order, selected, byId);
    if (order.length !== draft.order.length || order.some((id, i) => id !== draft.order[i])) {
      const gone = draft.referenceId !== null && !selected.has(draft.referenceId);
      patch(gone ? { order, referenceId: null } : { order });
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
