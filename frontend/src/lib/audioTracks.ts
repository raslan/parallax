import type { TrackChangeBody } from "@/types/audioControls";
import type { AudioTrackInfo } from "@/types/organize";

/** A track's language tag, or "" when it has none (`und` counts as none). */
export const trackLanguage = (l: string | null) => (!l || l === "und" ? "" : l);

const languageOf = (t: AudioTrackInfo) => trackLanguage(t.language).toLowerCase();

const NAMES = new Intl.DisplayNames(["en"], { type: "language" });

export function languageLabel(code: string): string {
  if (!code) return "Untagged";
  try {
    const name = NAMES.of(code);
    if (name && name !== code) return name;
  } catch {
    // Not a language code at all.
  }
  return code.toUpperCase();
}

// A key is the language, then `\u0001t<title>` or `\u0001p<n>` when the language alone is not enough.
const SEP = "\u0001";

export function trackKeys(tracks: AudioTrackInfo[]): string[] {
  const rows = tracks.map((t) => ({ language: languageOf(t), title: t.title?.trim() ?? "" }));
  const shares = (i: number) => rows.filter((r) => r.language === rows[i]!.language);
  const titled = rows.map(
    ({ title }, i) =>
      title !== "" &&
      shares(i).length > 1 &&
      shares(i).filter((r) => r.title === title).length === 1,
  );
  return rows.map(({ language, title }, i) => {
    if (titled[i]) return `${language}${SEP}t${title}`;
    const rest = rows.flatMap((r, j) => (r.language === language && !titled[j] ? [j] : []));
    return rest.length > 1 ? `${language}${SEP}p${rest.indexOf(i) + 1}` : language;
  });
}

function parseKey(key: string) {
  const [language = "", tag = ""] = key.split(SEP);
  return {
    language,
    title: tag.startsWith("t") ? tag.slice(1) : null,
    position: tag.startsWith("p") ? tag.slice(1) : null,
  };
}

function keyLabel(key: string, chosen?: string | null): string {
  const { language, title, position } = parseKey(key);
  const name = languageLabel(chosen ?? language);
  if (title !== null) return `${name} “${title}”`;
  return position === null ? name : `${name} ${position}`;
}

const untitled = (t: AudioTrackInfo) => !t.title?.trim();

interface GroupFile {
  path: string;
  version: string;
  tracks: AudioTrackInfo[];
  /** Per key of the group. */
  ordinals: number[];
}

export interface TrackGroup {
  id: string;
  /** In the order most of the group's files have them. */
  keys: string[];
  labels: string[];
  byPosition: boolean;
  files: GroupFile[];
  varies: ("order" | "codec" | "channels")[];
}

const inGroupOrder = (f: GroupFile) => f.ordinals.every((o, i) => o === i);

export function groupFiles(files: Omit<GroupFile, "ordinals">[]): TrackGroup[] {
  const groups = new Map<string, (Omit<GroupFile, "ordinals"> & { keys: string[] })[]>();
  for (const f of files) {
    const keys = trackKeys(f.tracks);
    const id = [...keys].sort().join("\u0002");
    groups.set(id, [...(groups.get(id) ?? []), { ...f, keys }]);
  }
  return [...groups]
    .map(([id, members]) => {
      const orders = new Map<string, { count: number; keys: string[] }>();
      for (const { keys } of members) {
        const order = keys.join("\u0002");
        orders.set(order, { keys, count: (orders.get(order)?.count ?? 0) + 1 });
      }
      const keys = [...orders.values()].reduce((a, b) => (b.count > a.count ? b : a)).keys;
      const inGroup = members.map((m) => ({
        path: m.path,
        version: m.version,
        tracks: m.tracks,
        ordinals: keys.map((k) => m.keys.indexOf(k)),
      }));
      const differs = (field: "codec" | "channels") =>
        keys.some((_, k) => new Set(inGroup.map((f) => f.tracks[f.ordinals[k]!]![field])).size > 1);
      const varies: TrackGroup["varies"] = [];
      if (!inGroup.every(inGroupOrder)) varies.push("order");
      if (differs("codec")) varies.push("codec");
      if (differs("channels")) varies.push("channels");
      return {
        id,
        keys,
        labels: keys.map((k) => keyLabel(k)),
        byPosition: keys.some((k) => parseKey(k).position !== null),
        files: inGroup,
        varies,
      };
    })
    .sort((a, b) => b.files.length - a.files.length);
}

export function groupTitle(group: TrackGroup): string {
  const parsed = group.keys.map(parseKey);
  const parts = parsed.flatMap(({ language, title, position }, i) => {
    if (title !== null) return [title];
    if (position === null) return [languageLabel(language)];
    const same = parsed.filter((p) => p.position !== null && p.language === language);
    const first = parsed.findIndex((p) => p.position !== null && p.language === language);
    return first === i ? [`${languageLabel(language)} ×${same.length}`] : [];
  });
  return parts.join(" + ");
}

export interface GroupEdit {
  actions: ("keep" | "remove" | "combine")[];
  defaultKey: number | "master" | null;
  languages: (string | null)[];
}

export const initialEdit = (group: TrackGroup): GroupEdit => ({
  actions: group.keys.map(() => "keep"),
  defaultKey: null,
  languages: group.keys.map(() => null),
});

/** `edit`, made while the group's keys were in the order `from`, for the order `to`. */
export function alignEdit(from: string[], edit: GroupEdit, to: string[]): GroupEdit {
  const at = to.map((k) => from.indexOf(k));
  return {
    actions: at.map((i) => edit.actions[i] ?? "keep"),
    languages: at.map((i) => edit.languages[i] ?? null),
    defaultKey:
      typeof edit.defaultKey === "number" ? to.indexOf(from[edit.defaultKey]!) : edit.defaultKey,
  };
}

export function editError(group: TrackGroup, edit: GroupEdit): string | null {
  if (group.keys.every((_, k) => edit.actions[k] === "remove")) return "Keep at least one track";
  if (typeof edit.defaultKey === "number" && edit.actions[edit.defaultKey] === "remove") {
    return "The default track cannot be removed";
  }
  return null;
}

/** Takes over a removed default: the next language left, its untitled track before a titled one. */
function successor(file: GroupFile, edit: GroupEdit, remove: number[]): number {
  const kept = file.tracks.flatMap((_, i) => (remove.includes(i) ? [] : [i]));
  const language = (i: number) =>
    edit.languages[file.ordinals.indexOf(i)] ?? languageOf(file.tracks[i]!);
  const first = kept[0]!;
  const main = kept.find((i) => language(i) === language(first) && untitled(file.tracks[i]!));
  return main ?? first;
}

function fileChange(file: GroupFile, edit: GroupEdit): TrackChangeBody | null {
  const picked = (action: "remove" | "combine") =>
    file.ordinals.filter((_, k) => edit.actions[k] === action).sort((a, b) => a - b);
  const remove = picked("remove");
  const combine = picked("combine");
  const languages: Record<number, string> = {};
  file.ordinals.forEach((ordinal, k) => {
    const code = edit.languages[k];
    if (
      code != null &&
      edit.actions[k] !== "remove" &&
      code !== languageOf(file.tracks[ordinal]!)
    ) {
      languages[ordinal] = code;
    }
  });

  let chosen: TrackChangeBody["default"] =
    typeof edit.defaultKey === "number" ? file.ordinals[edit.defaultKey]! : edit.defaultKey;
  const gone = (i: number) => remove.includes(i);
  // The default is going: name the next one, so the result is what the sheet shows.
  if (
    chosen === null &&
    file.tracks.some((t) => t.default) &&
    !file.tracks.some((t, i) => t.default && !gone(i))
  ) {
    chosen = successor(file, edit, remove);
  }
  const isDefaultAlready = chosen === 0 && file.tracks.every((t, i) => t.default === (i === 0));
  const unchanged =
    remove.length === 0 &&
    combine.length === 0 &&
    Object.keys(languages).length === 0 &&
    (chosen === null || isDefaultAlready);
  if (unchanged) return null;
  return {
    path: file.path,
    version: file.version,
    expect: file.tracks.map(({ language, title }) => ({ language, title })),
    remove,
    combine,
    default: chosen,
    languages,
  };
}

export function changesFor(group: TrackGroup, edit: GroupEdit): TrackChangeBody[] {
  if (editError(group, edit)) return [];
  return group.files.flatMap((f) => fileChange(f, edit) ?? []);
}

function resultDefault(group: TrackGroup, edit: GroupEdit): number | null {
  const stars = new Set(
    group.files.map((file) => {
      const chosen = fileChange(file, edit)?.default;
      const ordinal =
        typeof chosen === "number"
          ? chosen
          : file.tracks.findIndex(
              (t, i) => t.default && edit.actions[file.ordinals.indexOf(i)] !== "remove",
            );
      return file.ordinals.indexOf(ordinal);
    }),
  );
  const [only = -1] = stars;
  return stars.size === 1 && only >= 0 ? only : null;
}

export function resultLabels(group: TrackGroup, edit: GroupEdit): string[] {
  const star = resultDefault(group, edit);
  const kept = group.keys.map((_, k) => k).filter((k) => edit.actions[k] !== "remove");
  // A default the engine is handed moves first; shown as for a file in the group's order.
  const shown = group.files.find(inGroupOrder) ?? group.files[0]!;
  const chosen = fileChange(shown, edit)?.default;
  if (typeof chosen === "number") {
    const first = shown.ordinals.indexOf(chosen);
    kept.sort((a, b) => Number(a !== first) - Number(b !== first));
  }
  return kept.map((k) => keyLabel(group.keys[k]!, edit.languages[k]) + (k === star ? " ★" : ""));
}

function changeParts(group: TrackGroup, edit: GroupEdit, verbs: Verbs): string[] {
  const label = (k: number) => keyLabel(group.keys[k]!, edit.languages[k]);
  const removed = group.keys.flatMap((_, k) => (edit.actions[k] === "remove" ? [label(k)] : []));
  const tagged = group.keys.flatMap((key, k) => {
    const code = edit.languages[k];
    if (code == null || edit.actions[k] === "remove" || code === parseKey(key).language) return [];
    return [verbs.tag(keyLabel(key), languageLabel(code))];
  });
  return [
    ...(typeof edit.defaultKey === "number" ? [verbs.default(label(edit.defaultKey))] : []),
    ...(removed.length > 0 ? [`remove ${removed.join(", ")}`] : []),
    ...tagged,
  ];
}

interface Verbs {
  default: (label: string) => string;
  tag: (from: string, to: string) => string;
}

const SHORT: Verbs = {
  default: (label) => `default → ${label}`,
  tag: (from, to) => `${from} → ${to}`,
};
const LONG: Verbs = {
  default: (label) => `make ${label} the default`,
  tag: (from, to) => `tag ${from} as ${to}`,
};

const fileCount = (n: number) => (n === 1 ? "1 file" : `${n.toLocaleString()} files`);

/** "English becomes the default in 1 file, Korean in 1": the defaults nobody picked. */
function successorNote(group: TrackGroup, edit: GroupEdit): string {
  if (edit.defaultKey !== null) return "";
  const counts = new Map<number, number>();
  for (const file of group.files) {
    const chosen = fileChange(file, edit)?.default;
    if (typeof chosen !== "number") continue;
    const k = file.ordinals.indexOf(chosen);
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return [...counts]
    .sort(([a, m], [b, n]) => n - m || a - b)
    .map(([k, n], i) => {
      const label = keyLabel(group.keys[k]!, edit.languages[k]);
      return i === 0
        ? `${label} becomes the default in ${fileCount(n)}`
        : `${label} in ${n.toLocaleString()}`;
    })
    .join(", ");
}

export function editSummary(group: TrackGroup, edit: GroupEdit): string {
  if (changesFor(group, edit).length === 0) return "";
  const parts = [...changeParts(group, edit, SHORT), successorNote(group, edit)];
  return parts.filter(Boolean).join(" · ");
}

export function confirmLine(group: TrackGroup, edit: GroupEdit): string {
  const n = changesFor(group, edit).length;
  if (n === 0) return "";
  const note = successorNote(group, edit);
  const parts = changeParts(group, edit, LONG).join(", ");
  return `${fileCount(n)}: ${parts}${note && `. ${note}`}`;
}

export interface AllRule {
  defaultLanguage: string | null;
  keepOnly: string | null;
  combineAll: boolean;
}

export function editedLanguages(group: TrackGroup, edit?: GroupEdit): string[] {
  return group.keys.map((key, k) => edit?.languages[k] ?? parseKey(key).language);
}

export function applyRule(
  groups: TrackGroup[],
  edits: Record<string, GroupEdit>,
  rule: AllRule,
): { edits: Record<string, GroupEdit>; without: string[] } {
  const filled: Record<string, GroupEdit> = {};
  const without: string[] = [];
  for (const group of groups) {
    const languages = edits[group.id]?.languages ?? group.keys.map(() => null);
    const found = editedLanguages(group, edits[group.id]);
    const edit: GroupEdit = { ...initialEdit(group), languages };
    filled[group.id] = edit;
    const wanted = [rule.defaultLanguage, rule.keepOnly].filter((l) => l !== null);
    if (wanted.some((l) => !found.includes(l))) {
      without.push(...group.files.map((f) => f.path));
      continue;
    }
    if (rule.keepOnly !== null) {
      edit.actions = found.map((l) => (l === rule.keepOnly ? "keep" : "remove"));
    }
    if (rule.defaultLanguage !== null) {
      const candidates = found.flatMap((l, k) =>
        l === rule.defaultLanguage && edit.actions[k] === "keep" ? [k] : [],
      );
      const main = candidates.find((k) =>
        group.files.every((f) => untitled(f.tracks[f.ordinals[k]!]!)),
      );
      edit.defaultKey = main ?? candidates[0] ?? null;
    }
  }
  return { edits: filled, without };
}
