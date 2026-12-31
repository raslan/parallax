import { tooShortPick } from "@/lib/toolboxTrim";

/**
 * The trim a Toolbox page would send, nothing when the fix is not in use, and the selection row's
 * offer to drop the picked files it would leave nothing of. `trimming` once something is cut.
 */
export function useTrim(
  inUse: boolean,
  values: { trimStart: number; trimEnd: number },
  picked: readonly { id: number; duration: number | null }[],
  setSelected: (update: (prev: Set<number>) => Set<number>) => void,
) {
  const start = inUse ? values.trimStart : 0;
  const end = inUse ? values.trimEnd : 0;
  const trimming = start > 0 || end > 0;
  const short = trimming ? tooShortPick(picked, start, end) : null;
  return {
    trimming,
    start,
    end,
    skip: short && {
      count: short.count,
      what: "too short",
      why: "Shorter than the trim",
      onSkip: () => setSelected((prev) => new Set([...prev].filter((id) => !short.ids.has(id)))),
    },
  };
}
