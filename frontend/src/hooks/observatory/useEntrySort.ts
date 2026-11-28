import { useCallback, useState } from "react";
import { defaultSortDir } from "@/lib/observatorySort";
import type { ObsSort, ObsSortDir } from "@/types/observatory";

/**
 * The sort of Library and Audio: a key and a direction. A key starts in its own natural
 * direction; the toggle flips it, and picking another key starts that key fresh again.
 */
export function useEntrySort() {
  const [state, setState] = useState<{ sort: ObsSort; flipped: boolean }>({
    sort: "name",
    flipped: false,
  });
  const natural = defaultSortDir(state.sort);
  const dir: ObsSortDir = state.flipped ? (natural === "asc" ? "desc" : "asc") : natural;
  const setSort = useCallback((sort: ObsSort) => setState({ sort, flipped: false }), []);
  const toggleDir = useCallback(() => setState((s) => ({ ...s, flipped: !s.flipped })), []);
  return { sort: state.sort, dir, setSort, toggleDir };
}
