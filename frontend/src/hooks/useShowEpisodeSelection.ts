import { useSelection } from "@/hooks/useSelection";
import type { ShowEpisode } from "@/types/shows";

/** Rows an action can reach: the ones in the show, missing, deleted or failed. */
export const isSelectable = (e: ShowEpisode) =>
  e.state === "filed" || e.state === "missing" || e.state === "deleted" || e.state === "failed";

/** Picks by video id; searching never drops one. Each group is the picked rows an action fits. */
export function useShowEpisodeSelection(listed: ShowEpisode[]) {
  const { selected, toggle, setSelected, selectNone } = useSelection();
  const picked = listed.filter((e) => selected.has(e.id));
  const gone = (e: ShowEpisode) => e.state === "missing" || e.state === "deleted";
  const setMany = (ids: number[], on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      for (const v of ids) {
        if (on) next.add(v);
        else next.delete(v);
      }
      return next;
    });
  return {
    selected,
    toggle,
    setMany,
    clear: selectNone,
    picked,
    forgettable: picked.filter((e) => gone(e) || e.state === "failed"),
    deletable: picked.filter((e) => e.state === "filed"),
    fetchable: picked.filter((e) => gone(e) && e.source_id != null),
    movable: picked.filter((e) => e.state === "filed" && e.season != null),
  };
}
