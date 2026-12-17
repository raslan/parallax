import { arrayMove } from "@dnd-kit/sortable";
import type { ShowEpisode, ShowReorderSeason } from "@/types/shows";

export const NEW_SEASON_ZONE = "new-season-zone";

/** One season of the staged layout: only the filed videos, in the order wanted. */
export interface Column {
  key: string;
  /** null is a season that does not exist yet. */
  season: number | null;
  ids: number[];
}

const byEpisode = (a: ShowEpisode, b: ShowEpisode) =>
  (a.episode ?? 0) - (b.episode ?? 0) || a.id - b.id;

export function startLayout(episodes: ShowEpisode[]): Column[] {
  const seasons = new Map<number, number[]>();
  for (const e of episodes) {
    if (e.season == null) continue;
    if (!seasons.has(e.season)) seasons.set(e.season, []);
  }
  for (const e of [...episodes].sort(byEpisode)) {
    if (e.season != null && e.state === "filed") seasons.get(e.season)?.push(e.id);
  }
  return [...seasons.entries()]
    .sort(([a], [b]) => a - b)
    .map(([season, ids]) => ({ key: `s${season}`, season, ids }));
}

const find = (layout: Column[], id: number | string) =>
  layout.findIndex((c) => c.key === id || c.ids.includes(Number(id)));

/** Where a dragged video lands: before the row it is dropped on, at the end of a season, or in a new one. */
export function dropVideo(layout: Column[], activeId: number, overId: number | string): Column[] {
  const from = find(layout, activeId);
  if (from < 0) return layout;
  const without = layout.map((c, i) =>
    i === from ? { ...c, ids: c.ids.filter((id) => id !== activeId) } : c,
  );
  let next: Column[];
  if (overId === NEW_SEASON_ZONE) {
    const used = layout.map((c) => Number(c.key.replace("new", "")) || 0);
    next = [...without, { key: `new${Math.max(0, ...used) + 1}`, season: null, ids: [activeId] }];
  } else {
    const to = find(layout, overId);
    if (to < 0) return layout;
    if (to === from) {
      const ids = layout[from]?.ids ?? [];
      const target = ids.indexOf(Number(overId));
      return layout.map((c, i) =>
        i === from && target >= 0
          ? { ...c, ids: arrayMove(ids, ids.indexOf(activeId), target) }
          : c,
      );
    }
    const at = without[to]?.ids.indexOf(Number(overId)) ?? -1;
    next = without.map((c, i) => {
      if (i !== to) return c;
      const ids = [...c.ids];
      ids.splice(at < 0 ? ids.length : at, 0, activeId);
      return { ...c, ids };
    });
  }
  return next.filter((c) => c.season !== null || c.ids.length > 0);
}

export function toPayload(layout: Column[]): ShowReorderSeason[] {
  return layout.map((c) => ({ season: c.season, video_ids: c.ids }));
}

/** Videos whose season or place differs from where they started. */
export function stagedChanges(start: Column[], now: Column[]): number {
  const was = new Map<number, string>();
  for (const c of start) c.ids.forEach((id, i) => was.set(id, `${c.key}:${i}`));
  let n = 0;
  for (const c of now) c.ids.forEach((id, i) => (was.get(id) === `${c.key}:${i}` ? 0 : n++));
  return n;
}
