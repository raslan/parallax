import { COMMON_LANGS } from "@/lib/subtitle-langs";
import type { TrackChangeBody } from "@/types/audioControls";
import type { AudioTrackInfo } from "@/types/organize";

/** A track's language tag, or "" when it has none (`und` counts as none). */
export const trackLanguage = (l: string | null) => (!l || l === "und" ? "" : l);

const languageOf = (t: AudioTrackInfo) => trackLanguage(t.language).toLowerCase();

const NAMES = new Intl.DisplayNames(["en"], { type: "language" });

function nameLanguage(code: string): string {
  if (!code) return "Untagged";
  try {
    const name = NAMES.of(code);
    if (name && name !== code) return name;
  } catch {
    // Not a language code at all.
  }
  return code.toUpperCase();
}

// `Intl` is slow, and a filter asks for every track of every file.
const labels = new Map<string, string>();

export function languageLabel(code: string): string {
  let label = labels.get(code);
  if (label === undefined) labels.set(code, (label = nameLanguage(code)));
  return label;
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

/** What the track under `key` can be tagged: its own language first, as no change. `chosen` is
 * offered even when it is not one of the usual languages. */
export function languageChoices(
  key: string,
  chosen: string | null = null,
): { code: string | null; label: string }[] {
  const current = languageLabel(parseKey(key).language);
  const choices = [
    { code: null, label: current },
    ...COMMON_LANGS.filter((l) => l.label !== current).map(({ iso3, label }) => ({
      code: iso3 as string | null,
      label,
    })),
  ];
  if (chosen !== null && !choices.some((c) => c.code === chosen)) {
    choices.push({ code: chosen, label: languageLabel(chosen) });
  }
  return choices;
}

/** A suggestion is prefilled only when every file says the same with at least this confidence. */
const CONFIDENT = 0.8;

export interface DetectionVerdict {
  /** The language to prefill, or null when unsure. */
  language: string | null;
  /** The language most files named, sure or not. */
  top: string | null;
  /** How many files named `top` with confidence. */
  agree: number;
  total: number;
}

export function detectionVerdict(
  results: { language: string | null; confidence: number }[],
): DetectionVerdict {
  const named = new Map<string, number>();
  for (const { language } of results) {
    if (language) named.set(language, (named.get(language) ?? 0) + 1);
  }
  const top = [...named].sort(([, a], [, b]) => b - a)[0]?.[0] ?? null;
  const agree = results.filter((r) => r.language === top && r.confidence >= CONFIDENT).length;
  const total = results.length;
  return { language: agree === total && total > 0 ? top : null, top, agree, total };
}

export function verdictLabel({ language, top, agree, total }: DetectionVerdict): string {
  const count = `${agree}/${total}`;
  if (language !== null) return `${languageLabel(language)} (${count})`;
  return `Unsure (${count}${top === null ? "" : ` ${languageLabel(top)}`})`;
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

/** `edit` with the suggested language (by key) chosen, as no change where the tag already says
 * so. A track being removed is left alone. */
export function withSuggestions(
  group: TrackGroup,
  edit: GroupEdit,
  suggested: Map<string, string>,
): GroupEdit {
  const languages = group.keys.map((key, k) => {
    const code = suggested.get(key);
    if (code === undefined || edit.actions[k] === "remove") return edit.languages[k] ?? null;
    return code === parseKey(key).language ? null : code;
  });
  return { ...edit, languages };
}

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

const combinedKeys = (edit: GroupEdit) =>
  edit.actions.flatMap((action, k) => (action === "combine" ? [k] : []));

/** The default as it is sent: one picked on a mixed track is the combined track's. */
export function pickedDefault(edit: GroupEdit): GroupEdit["defaultKey"] {
  const key = edit.defaultKey;
  return typeof key === "number" && edit.actions[key] === "combine" ? "master" : key;
}

export function editError(group: TrackGroup, edit: GroupEdit): string | null {
  if (group.keys.every((_, k) => edit.actions[k] === "remove")) return "Keep at least one track";
  const combined = combinedKeys(edit).length;
  if (combined === 1 || (combined === 0 && edit.defaultKey === "master")) {
    return "Mark two or more tracks to combine";
  }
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

  const pick = pickedDefault(edit);
  let chosen: TrackChangeBody["default"] = typeof pick === "number" ? file.ordinals[pick]! : pick;
  const gone = (i: number) => remove.includes(i);
  // The default is going: name the next one, so the result is what the sheet shows.
  if (
    chosen === null &&
    file.tracks.some((t) => t.default) &&
    !file.tracks.some((t, i) => t.default && !gone(i))
  ) {
    const next = successor(file, edit, remove);
    chosen = combine.includes(next) ? "master" : next;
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

/** A group key, the combined track, or null when the file marks no track as default. */
type Default = number | "master" | null;

function defaultAfter(file: GroupFile, edit: GroupEdit): Default {
  const chosen = fileChange(file, edit)?.default ?? null;
  if (chosen === "master") return chosen;
  if (chosen !== null) return file.ordinals.indexOf(chosen);
  const action = (i: number) => edit.actions[file.ordinals.indexOf(i)];
  const kept = file.tracks.findIndex((t, i) => t.default && action(i) === "keep");
  // The combined track sits at the first mixed place, flagged when any mixed track was.
  const mixed = file.tracks.some((t, i) => t.default && action(i) === "combine");
  const at = file.tracks.findIndex((_, i) => action(i) === "combine");
  if (mixed && (kept < 0 || at < kept)) return "master";
  return kept < 0 ? null : file.ordinals.indexOf(kept);
}

/** The positions of `keys` when nothing else tells them apart, as in layers of one language. */
function positions(group: TrackGroup, keys: number[]): string[] | null {
  const parsed = keys.map((k) => parseKey(group.keys[k]!));
  const alike = parsed.every((p) => p.position !== null && p.language === parsed[0]!.language);
  if (!alike) return null;
  return parsed.map((p) => p.position!).sort((a, b) => Number(a) - Number(b));
}

/** "Korean 1, 2, 3", or each track by its own name. */
function mixedNames(group: TrackGroup, keys: number[]): string {
  const by = positions(group, keys);
  if (!by) return keys.map((k) => keyLabel(group.keys[k]!)).join(", ");
  return `${languageLabel(parseKey(group.keys[keys[0]!]!).language)} ${by.join(", ")}`;
}

function combinedLabel(group: TrackGroup, edit: GroupEdit): string {
  const keys = combinedKeys(edit);
  const names =
    positions(group, keys)?.join("+") ??
    keys.map((k) => keyLabel(group.keys[k]!, edit.languages[k])).join(" + ");
  return `Combined (${names})`;
}

export function resultLabels(group: TrackGroup, edit: GroupEdit): string[] {
  const stars = new Set(group.files.map((file) => defaultAfter(file, edit)));
  const star = stars.size === 1 ? [...stars][0] : null;
  const first = combinedKeys(edit)[0];
  const rows = group.keys.flatMap<number | "master">((_, k) => {
    if (edit.actions[k] === "keep") return [k];
    return k === first ? ["master"] : [];
  });
  // A default the engine is handed moves first; shown as for a file in the group's order.
  const shown = group.files.find(inGroupOrder) ?? group.files[0]!;
  const chosen = fileChange(shown, edit)?.default;
  if (chosen != null) {
    const top = chosen === "master" ? chosen : shown.ordinals.indexOf(chosen);
    rows.sort((a, b) => Number(a !== top) - Number(b !== top));
  }
  return rows.map((row) => {
    const label =
      row === "master"
        ? combinedLabel(group, edit)
        : keyLabel(group.keys[row]!, edit.languages[row]);
    return label + (row === star ? " ★" : "");
  });
}

function changeParts(group: TrackGroup, edit: GroupEdit, verbs: Verbs): string[] {
  const label = (k: number) => keyLabel(group.keys[k]!, edit.languages[k]);
  const combined = combinedKeys(edit);
  const removed = group.keys.flatMap((_, k) => (edit.actions[k] === "remove" ? [label(k)] : []));
  const newTag = (k: number) => {
    const code = edit.languages[k];
    return code != null && code !== parseKey(group.keys[k]!).language;
  };
  const tagged = group.keys.flatMap((key, k) =>
    edit.actions[k] === "keep" && newTag(k)
      ? [verbs.tag(keyLabel(key), languageLabel(edit.languages[k]!))]
      : [],
  );
  // A mixed track is gone, so its new tag shows only as the combined track's.
  const languages = new Set(combined.map((k) => editedLanguages(group, edit)[k]!));
  const mixedTag =
    combined.some(newTag) && languages.size === 1 ? languageLabel([...languages][0]!) : "";
  const pick = pickedDefault(edit);
  return [
    ...(combined.length > 0 ? [verbs.combine(mixedNames(group, combined), mixedTag)] : []),
    ...(pick === null ? [] : [verbs.default(pick === "master" ? verbs.master : label(pick))]),
    ...(removed.length > 0 ? [`remove ${removed.join(", ")}`] : []),
    ...tagged,
  ];
}

interface Verbs {
  master: string;
  combine: (names: string, tag: string) => string;
  default: (label: string) => string;
  tag: (from: string, to: string) => string;
  /** The default nobody picked, when every file ends up with the same one. */
  same: (of: Default, label: string) => string;
  differs: (counts: string) => string;
}

const SHORT: Verbs = {
  master: "Combined",
  combine: (names, tag) => `combine ${names}${tag && ` → ${tag}`}`,
  default: (label) => `default → ${label}`,
  tag: (from, to) => `${from} → ${to}`,
  same: (of, label) => {
    if (of === null) return "no default marked";
    return of === "master" ? `default → ${label}` : `default stays ${label}`;
  },
  differs: (counts) => `default: ${counts}`,
};
const LONG: Verbs = {
  master: "the combined track",
  combine: (names, tag) => `combine ${names} into one track${tag && ` tagged ${tag}`}`,
  default: (label) => `make ${label} the default`,
  tag: (from, to) => `tag ${from} as ${to}`,
  same: (of, label) => {
    if (of === null) return "No track is marked default";
    return of === "master" ? "The combined track is the default" : `${label} is the default`;
  },
  differs: (counts) => `Default: ${counts}`,
};

const fileCount = (n: number) => (n === 1 ? "1 file" : `${n.toLocaleString()} files`);

/** "English becomes the default in 1 file, Korean in 1": the defaults nobody picked, and where a
 * file that flagged several keeps only one. */
function successorNote(group: TrackGroup, edit: GroupEdit): string {
  if (edit.defaultKey !== null) return "";
  const becomes = new Map<number, number>();
  const stays = new Map<number, number>();
  const add = (counts: Map<number, number>, k: number) => counts.set(k, (counts.get(k) ?? 0) + 1);
  for (const file of group.files) {
    const change = fileChange(file, edit);
    if (!change) continue;
    if (typeof change.default === "number") {
      add(becomes, file.ordinals.indexOf(change.default));
    } else if (file.tracks.filter((t) => t.default).length > 1) {
      const left = defaultAfter(file, edit);
      if (typeof left === "number") add(stays, left);
    }
  }
  const ranked = (counts: Map<number, number>) =>
    [...counts].sort(([a, m], [b, n]) => n - m || a - b);
  const label = (k: number) => keyLabel(group.keys[k]!, edit.languages[k]);
  return [
    ...ranked(becomes).map(([k, n], i) =>
      i === 0
        ? `${label(k)} becomes the default in ${fileCount(n)}`
        : `${label(k)} in ${n.toLocaleString()}`,
    ),
    ...ranked(stays).map(([k, n]) => `${label(k)} stays the default in ${fileCount(n)}`),
  ].join(", ");
}

/** Where the default ends up in each file when tracks are combined and none was picked. */
function combinedNote(group: TrackGroup, edit: GroupEdit, verbs: Verbs): string {
  if (pickedDefault(edit) !== null) return "";
  const counts = new Map<Default, number>();
  for (const file of group.files) {
    const of = defaultAfter(file, edit);
    counts.set(of, (counts.get(of) ?? 0) + 1);
  }
  const name = (of: Default) => {
    if (of === null) return "none";
    return of === "master" ? verbs.master : keyLabel(group.keys[of]!, edit.languages[of]);
  };
  const sorted = [...counts].sort(([, m], [, n]) => n - m);
  if (sorted.length === 1) return verbs.same(sorted[0]![0], name(sorted[0]![0]));
  return verbs.differs(
    sorted
      .map(([of, n], i) => {
        const count = i === 0 && verbs === LONG ? fileCount(n) : n.toLocaleString();
        return `${name(of)} in ${count}`;
      })
      .join(", "),
  );
}

const defaultNote = (group: TrackGroup, edit: GroupEdit, verbs: Verbs) =>
  combinedKeys(edit).length > 0 ? combinedNote(group, edit, verbs) : successorNote(group, edit);

export function editSummary(group: TrackGroup, edit: GroupEdit): string {
  if (changesFor(group, edit).length === 0) return "";
  const parts = [...changeParts(group, edit, SHORT), defaultNote(group, edit, SHORT)];
  return parts.filter(Boolean).join(" · ");
}

export function confirmLine(group: TrackGroup, edit: GroupEdit): string {
  const n = changesFor(group, edit).length;
  if (n === 0) return "";
  const note = defaultNote(group, edit, LONG);
  const parts = changeParts(group, edit, LONG).join(", ");
  return `${fileCount(n)}: ${parts}${note && `. ${note}`}`;
}

/** Why combining this group is worth a second look: it mixes different languages. */
export function mixWarning(group: TrackGroup, edit: GroupEdit): string {
  const all = editedLanguages(group, edit);
  const languages = [...new Set(combinedKeys(edit).map((k) => all[k]!))];
  const n = changesFor(group, edit).length;
  if (n === 0 || languages.length < 2) return "";
  const labels = languages.map(languageLabel);
  const names = `${labels.slice(0, -1).join(", ")} and ${labels.at(-1)}`;
  return `${fileCount(n)} ${n === 1 ? "mixes" : "mix"} languages: ${names} will be heard at the same time, in one track with no single language.`;
}

export interface AllRule {
  defaultLanguage: string | null;
  keepOnly: string | null;
  combineAll: boolean;
}

export function editedLanguages(group: TrackGroup, edit?: GroupEdit): string[] {
  return group.keys.map((key, k) => edit?.languages[k] ?? parseKey(key).language);
}

/** The kept track of `language` that Default takes: one untitled in every file, else the first. */
function mainTrack(
  group: TrackGroup,
  found: string[],
  actions: GroupEdit["actions"],
  language: string,
): number | null {
  const candidates = found.flatMap((l, k) =>
    l === language && actions[k] !== "remove" ? [k] : [],
  );
  const main = candidates.find((k) =>
    group.files.every((f) => untitled(f.tracks[f.ordinals[k]!]!)),
  );
  return main ?? candidates[0] ?? null;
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
    if (rule.combineAll) {
      if (group.keys.length > 1) edit.actions = group.keys.map(() => "combine");
      continue;
    }
    const wanted = [rule.defaultLanguage, rule.keepOnly].filter((l) => l !== null);
    if (wanted.some((l) => !found.includes(l))) {
      without.push(...group.files.map((f) => f.path));
      continue;
    }
    if (rule.keepOnly !== null) {
      edit.actions = found.map((l) => (l === rule.keepOnly ? "keep" : "remove"));
    }
    if (rule.defaultLanguage !== null) {
      edit.defaultKey = mainTrack(group, found, edit.actions, rule.defaultLanguage);
    }
  }
  return { edits: filled, without };
}

/** `after`, with what the card's rules set worked out again when a chosen tag changes which
 * tracks are in their language. */
export function refill(
  group: TrackGroup,
  before: GroupEdit,
  after: GroupEdit,
  rule: AllRule,
): GroupEdit {
  const old = editedLanguages(group, before);
  const found = editedLanguages(group, after);
  const moved = (language: string | null) =>
    language !== null && found.some((l, k) => (l === language) !== (old[k] === language));
  // Combine all shuts both language rules out.
  if (rule.combineAll || (!moved(rule.defaultLanguage) && !moved(rule.keepOnly))) return after;
  const { edits, without } = applyRule([group], { [group.id]: after }, rule);
  // The card only keeps or removes: a kept track marked Combine by hand stays so.
  const actions =
    rule.keepOnly === null
      ? after.actions
      : edits[group.id]!.actions.map((action, k) =>
          action === "keep" && after.actions[k] === "combine" ? "combine" : action,
        );
  let { defaultKey } = after;
  if (rule.defaultLanguage !== null) {
    // A group without the language is left alone, as the card leaves it.
    defaultKey = without.length > 0 ? null : mainTrack(group, found, actions, rule.defaultLanguage);
  } else if (
    (typeof defaultKey === "number" && actions[defaultKey] === "remove") ||
    (defaultKey === "master" && !actions.includes("combine"))
  ) {
    defaultKey = null;
  }
  return { ...after, actions, defaultKey };
}
