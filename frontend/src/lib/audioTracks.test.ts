import { describe, expect, it } from "vitest";
import {
  alignEdit,
  applyRule,
  changesFor,
  confirmLine,
  detectionVerdict,
  editError,
  editSummary,
  groupFiles,
  groupTitle,
  initialEdit,
  languageChoices,
  languageLabel,
  mixWarning,
  refill,
  resultLabels,
  trackKeys,
  withSuggestions,
  type AllRule,
  type GroupEdit,
  type TrackGroup,
} from "./audioTracks";
import type { AudioTrackInfo } from "@/types/organize";

/** `"jpn"`, `"eng*"` (default), `"eng:Commentary"`, `"-"` (no tag). */
function tracks(...specs: string[]): AudioTrackInfo[] {
  return specs.map((spec, index) => {
    const [head = "", title] = spec.split(":");
    const language = head.replace("*", "");
    return {
      index: index + 1,
      codec: "aac",
      channels: 2,
      layout: "stereo",
      sample_rate: 48000,
      bitrate: 128000,
      language: language === "-" ? null : language,
      title: title ?? null,
      default: head.endsWith("*"),
    };
  });
}

const file = (path: string, ...specs: string[]) => ({
  path,
  version: `v-${path}`,
  tracks: tracks(...specs),
});
const only = (groups: TrackGroup[]) => {
  expect(groups).toHaveLength(1);
  return groups[0]!;
};
const edit = (group: TrackGroup, patch: Partial<GroupEdit>): GroupEdit => ({
  ...initialEdit(group),
  ...patch,
});
const keyOf = (group: TrackGroup, label: string) => group.labels.indexOf(label);

describe("groupFiles", () => {
  it("puts two files with the same languages in another order in one group", () => {
    const group = only(groupFiles([file("a", "jpn*", "eng"), file("b", "eng", "jpn*")]));
    expect(group.labels).toEqual(["Japanese", "English"]);
    expect(group.varies).toContain("order");
    expect(group.byPosition).toBe(false);

    const changes = changesFor(group, edit(group, { defaultKey: keyOf(group, "English") }));
    expect(changes.map((c) => [c.path, c.default])).toEqual([
      ["a", 1],
      ["b", 0],
    ]);
    expect(changes[0]).toEqual({
      path: "a",
      version: "v-a",
      expect: [
        { language: "jpn", title: null },
        { language: "eng", title: null },
      ],
      remove: [],
      combine: [],
      default: 1,
      languages: {},
    });
  });

  it("keeps untagged apart from English, with und the same as no tag", () => {
    const groups = groupFiles([
      file("a", "und", "jpn"),
      file("b", "-", "jpn"),
      file("c", "eng", "jpn"),
    ]);
    expect(groups.map((g) => g.files.map((f) => f.path))).toEqual([["a", "b"], ["c"]]);
    expect(groupTitle(groups[0]!)).toBe("Untagged + Japanese");
  });

  it("matches repeated untitled tracks by position", () => {
    const group = only(groupFiles([file("a", "kor", "kor", "kor")]));
    expect(group.byPosition).toBe(true);
    expect(group.labels).toEqual(["Korean 1", "Korean 2", "Korean 3"]);
    expect(groupTitle(group)).toBe("Korean ×3");
  });

  it("tells a repeated language apart by its titles, whatever the order", () => {
    const group = only(
      groupFiles([file("a", "jpn", "jpn:Commentary"), file("b", "jpn:Commentary", "jpn")]),
    );
    expect(group.byPosition).toBe(false);
    expect(group.labels).toEqual(["Japanese", "Japanese “Commentary”"]);
    expect(group.files.map((f) => f.ordinals)).toEqual([
      [0, 1],
      [1, 0],
    ]);
  });

  it("ignores a title on a language that appears once", () => {
    only(groupFiles([file("a", "jpn", "eng:Dub"), file("b", "jpn", "eng")]));
    expect(trackKeys(tracks("eng:Dub"))).toEqual(trackKeys(tracks("eng")));
  });

  it("uses position when two titles are equal", () => {
    const group = only(groupFiles([file("a", "eng:Mix", "eng:Mix")]));
    expect(group.byPosition).toBe(true);
  });

  it("reports codec and channel differences between files", () => {
    const b = file("b", "jpn", "eng");
    b.tracks[1] = { ...b.tracks[1]!, codec: "opus", channels: 6 };
    const group = only(groupFiles([file("a", "jpn", "eng"), b]));
    expect(group.varies).toEqual(["codec", "channels"]);
  });

  it("orders a group as most of its files are, and the biggest group first", () => {
    const groups = groupFiles([
      file("z", "kor", "eng"),
      file("a", "eng", "jpn"),
      file("b", "jpn", "eng"),
      file("c", "jpn", "eng"),
    ]);
    expect(groups.map((g) => g.labels)).toEqual([
      ["Japanese", "English"],
      ["Korean", "English"],
    ]);
  });
});

describe("changesFor", () => {
  const group = only(groupFiles([file("a", "jpn*", "eng"), file("b", "eng*", "jpn")]));
  const english = keyOf(group, "English");

  it("gives nothing for an unchanged edit", () => {
    expect(changesFor(group, initialEdit(group))).toEqual([]);
  });

  it("leaves out a file whose default is already first and the only one", () => {
    expect(changesFor(group, edit(group, { defaultKey: english })).map((c) => c.path)).toEqual([
      "a",
    ]);
  });

  it("changes a default that is not first, or not the only one", () => {
    const other = only(groupFiles([file("a", "jpn", "eng*"), file("b", "eng*", "jpn*")]));
    const changes = changesFor(other, edit(other, { defaultKey: keyOf(other, "English") }));
    expect(changes.map((c) => c.path)).toEqual(["a", "b"]);
  });

  it("names the next default when the current one is removed", () => {
    const [a, b] = changesFor(group, edit(group, { actions: ["remove", "keep"] }));
    expect(a).toMatchObject({ path: "a", remove: [0], default: 1 });
    expect(b).toMatchObject({ path: "b", remove: [1], default: null });
  });

  it("sends only language tags that differ", () => {
    const changes = changesFor(group, edit(group, { languages: ["jpn", "fre"] }));
    expect(changes.map((c) => c.languages)).toEqual([{ 1: "fre" }, { 0: "fre" }]);
  });

  it("refuses to remove every track, or the picked default", () => {
    const all = edit(group, { actions: ["remove", "remove"] });
    expect(editError(group, all)).toBe("Keep at least one track");
    expect(changesFor(group, all)).toEqual([]);
    const lost = edit(group, { actions: ["keep", "remove"], defaultKey: english });
    expect(editError(group, lost)).toBe("The default track cannot be removed");
    expect(editError(group, initialEdit(group))).toBeNull();
  });
});

describe("the After line and the summaries", () => {
  const group = only(
    groupFiles([
      file("a", "jpn*", "eng", "eng:Commentary"),
      file("b", "jpn*", "eng", "eng:Commentary"),
    ]),
  );

  it("shows the default first with a star, without removed tracks", () => {
    const chosen = edit(group, { defaultKey: 1, actions: ["keep", "keep", "remove"] });
    expect(resultLabels(group, chosen)).toEqual(["English ★", "Japanese"]);
    expect(editSummary(group, chosen)).toBe("default → English · remove English “Commentary”");
    expect(confirmLine(group, chosen)).toBe(
      "2 files: make English the default, remove English “Commentary”",
    );
  });

  it("stars the current default when nothing changes it", () => {
    expect(resultLabels(group, initialEdit(group))).toEqual([
      "Japanese ★",
      "English",
      "English “Commentary”",
    ]);
    expect(editSummary(group, initialEdit(group))).toBe("");
  });

  it("stars nothing when the files keep different defaults", () => {
    const mixed = only(groupFiles([file("a", "jpn*", "eng"), file("b", "jpn", "eng*")]));
    expect(resultLabels(mixed, initialEdit(mixed))).toEqual(["Japanese", "English"]);
  });
});

describe("removing the current default", () => {
  const keepOnlyEnglish = (group: TrackGroup) =>
    applyRule([group], {}, { defaultLanguage: null, keepOnly: "eng", combineAll: false }).edits[
      group.id
    ]!;

  it("says which track takes over, per successor", () => {
    const group = only(
      groupFiles([file("a", "jpn*", "eng", "kor"), file("b", "jpn*", "kor", "eng")]),
    );
    const chosen = edit(group, { actions: ["remove", "keep", "keep"] });
    expect(changesFor(group, chosen).map((c) => c.default)).toEqual([1, 1]);
    expect(confirmLine(group, chosen)).toBe(
      "2 files: remove Japanese. English becomes the default in 1 file, Korean in 1",
    );
    expect(editSummary(group, chosen)).toBe(
      "remove Japanese · English becomes the default in 1 file, Korean in 1",
    );
  });

  it("says nothing of a successor when the default stays or was picked", () => {
    const group = only(groupFiles([file("a", "jpn*", "eng", "kor")]));
    const stays = edit(group, { actions: ["keep", "keep", "remove"] });
    expect(confirmLine(group, stays)).toBe("1 file: remove Korean");
    const picked = edit(group, { actions: ["remove", "keep", "keep"], defaultKey: 2 });
    expect(confirmLine(group, picked)).toBe("1 file: make Korean the default, remove Japanese");
  });

  it("hands the default to the main track of a language, not a titled one before it", () => {
    const group = only(groupFiles([file("a", "jpn*", "eng:Commentary", "eng")]));
    const chosen = keepOnlyEnglish(group);
    expect(changesFor(group, chosen)[0]).toMatchObject({ remove: [0], default: 2 });
    expect(resultLabels(group, chosen)).toEqual(["English ★", "English “Commentary”"]);
    expect(confirmLine(group, chosen)).toBe(
      "1 file: remove Japanese. English becomes the default in 1 file",
    );
  });
});

it("fills the default language with the main track when a titled one comes first", () => {
  const group = only(groupFiles([file("a", "eng:Commentary", "eng")]));
  const rule = { defaultLanguage: "eng", keepOnly: null, combineAll: false };
  const { edits } = applyRule([group], {}, rule);
  expect(group.labels[edits[group.id]!.defaultKey as number]).toBe("English");
});

it("keeps an edit on the same tracks when the group's order changes", () => {
  const before = only(groupFiles([file("a", "jpn", "eng")]));
  const after = only(
    groupFiles([file("a", "jpn", "eng"), file("b", "eng", "jpn"), file("c", "eng", "jpn")]),
  );
  expect(after.labels).toEqual(["English", "Japanese"]);
  const made = edit(before, { defaultKey: 1, actions: ["remove", "keep"], languages: [null, "x"] });
  expect(alignEdit(before.keys, made, after.keys)).toEqual({
    defaultKey: 0,
    actions: ["keep", "remove"],
    languages: ["x", null],
  });
});

it("names languages from their codes", () => {
  expect(["jpn", "ger", "", "qqq"].map(languageLabel)).toEqual([
    "Japanese",
    "German",
    "Untagged",
    "QQQ",
  ]);
});

describe("languageChoices", () => {
  it("offers a track's own tag first, as no change, and never that language twice", () => {
    const [current, ...others] = languageChoices("deu");
    expect(current).toEqual({ code: null, label: "German" });
    expect(others.map((c) => c.label)).not.toContain("German");
    expect(others).toContainEqual({ code: "jpn", label: "Japanese" });
    // The ISO 639-2 /B codes, as the server reads every file's tags.
    expect(others).toContainEqual({ code: "fre", label: "French" });
    expect(languageChoices("")[0]).toEqual({ code: null, label: "Untagged" });
  });

  it("offers ISO 639-2 codes that name the language beside them", () => {
    const codes = languageChoices("").slice(1);
    expect(codes).toHaveLength(18);
    for (const { code, label } of codes) {
      expect(code).toMatch(/^[a-z]{3}$/);
      expect(languageLabel(code!)).toBe(label);
    }
  });

  it("includes a chosen language that is not in the usual list", () => {
    expect(languageChoices("", "hin")).toContainEqual({ code: "hin", label: "Hindi" });
    expect(languageChoices("", "jpn")).toHaveLength(19);
  });
});

describe("detectionVerdict", () => {
  const heard = (language: string | null, confidence = 0.95) => ({ language, confidence });

  it("names a language only when every file agrees with confidence", () => {
    expect(detectionVerdict([heard("jpn"), heard("jpn", 0.8), heard("jpn")])).toEqual({
      language: "jpn",
      top: "jpn",
      agree: 3,
      total: 3,
    });
  });

  it.each([
    ["one dissenter", heard("kor")],
    ["one low confidence", heard("jpn", 0.79)],
    ["one silent file", heard(null, 0)],
  ])("is unsure with %s", (_, odd) => {
    expect(detectionVerdict([heard("jpn"), odd, heard("jpn")])).toEqual({
      language: null,
      top: "jpn",
      agree: 2,
      total: 3,
    });
  });

  it("names nothing when nothing was heard", () => {
    expect(detectionVerdict([heard(null, 0), heard(null, 0)])).toEqual({
      language: null,
      top: null,
      agree: 0,
      total: 2,
    });
    expect(detectionVerdict([]).language).toBeNull();
  });
});

describe("withSuggestions", () => {
  const group = () => only(groupFiles([file("a", "-", "eng")]));

  it("chooses a suggested language by key, and no change when it is the tag already there", () => {
    const g = group();
    const suggested = withSuggestions(
      g,
      edit(g, { languages: [null, "fre"] }),
      new Map([
        [g.keys[0]!, "jpn"],
        [g.keys[1]!, "eng"],
      ]),
    );
    expect(suggested.languages).toEqual(["jpn", null]);
  });

  it("leaves a track without a suggestion as it was", () => {
    const g = group();
    const made = edit(g, { languages: [null, "fre"], defaultKey: 1 });
    expect(withSuggestions(g, made, new Map())).toEqual(made);
  });
});

describe("refill", () => {
  const untagged = only(groupFiles([file("u", "jpn*", "-")]));
  const plain = initialEdit(untagged);
  const tagged = edit(untagged, { languages: [null, "eng"] });
  const rules: AllRule = { defaultLanguage: "eng", keepOnly: "eng", combineAll: false };

  it("fills the card's rules in once a chosen tag gives the group their language", () => {
    expect(refill(untagged, plain, tagged, rules)).toEqual({
      ...tagged,
      actions: ["remove", "keep"],
      defaultKey: 1,
    });
  });

  it("takes them back when the tag goes", () => {
    const filled = refill(untagged, plain, tagged, rules);
    expect(refill(untagged, filled, { ...filled, languages: [null, null] }, rules)).toEqual(plain);
  });

  const dual = only(groupFiles([file("d", "jpn*", "eng", "kor")]));
  const english: AllRule = { defaultLanguage: "eng", keepOnly: null, combineAll: false };
  const retag = (from: GroupEdit, languages: (string | null)[], by: AllRule) =>
    refill(dual, from, { ...from, languages }, by);

  it("moves the default with the language as tags move between tracks", () => {
    const start = applyRule([dual], {}, english).edits[dual.id]!;
    expect(start.defaultKey).toBe(1);
    const both = retag(start, ["eng", null, null], english);
    expect(both.defaultKey).toBe(0);
    const swapped = retag(both, ["eng", "jpn", null], english);
    expect(swapped.defaultKey).toBe(0);
    expect(retag(swapped, [null, "eng", null], english).defaultKey).toBe(1);
  });

  it("works out Keep only again the same way", () => {
    const only: AllRule = { defaultLanguage: null, keepOnly: "eng", combineAll: false };
    const start = applyRule([dual], {}, only).edits[dual.id]!;
    expect(start.actions).toEqual(["remove", "keep", "remove"]);
    const both = retag(start, ["eng", null, null], only);
    expect(both.actions).toEqual(["keep", "keep", "remove"]);
    expect(retag(both, ["eng", "jpn", null], only).actions).toEqual(["keep", "remove", "remove"]);
  });

  it("keeps the hand edits the rule does not set", () => {
    const removed = edit(dual, { actions: ["keep", "keep", "remove"], defaultKey: 1 });
    expect(retag(removed, ["eng", null, null], english)).toMatchObject({
      actions: ["keep", "keep", "remove"],
      defaultKey: 0,
    });
    const keep: AllRule = { defaultLanguage: null, keepOnly: "eng", combineAll: false };
    const picked = edit(dual, { actions: ["remove", "keep", "remove"], defaultKey: 1 });
    expect(retag(picked, ["eng", null, null], keep).defaultKey).toBe(1);
    // A pick on a track the rule now removes is dropped, as removing it by hand does.
    expect(retag(picked, [null, "jpn", "eng"], keep).defaultKey).toBeNull();
  });

  it("does not hand the default to a track removed by hand", () => {
    const hand = edit(dual, { actions: ["remove", "keep", "keep"], defaultKey: 1 });
    expect(retag(hand, ["eng", null, "eng"], english).defaultKey).toBe(1);
  });

  it("changes nothing while every track is to be combined", () => {
    const all: AllRule = { defaultLanguage: "eng", keepOnly: "eng", combineAll: true };
    const hand = edit(dual, { actions: ["combine", "combine", "combine"], defaultKey: "master" });
    expect(retag(hand, ["eng", null, null], all)).toEqual({
      ...hand,
      languages: ["eng", null, null],
    });
  });

  it("keeps a hand Combine on the tracks Keep only still keeps", () => {
    const keep: AllRule = { defaultLanguage: null, keepOnly: "eng", combineAll: false };
    const hand = edit(dual, {
      actions: ["remove", "combine", "combine"],
      defaultKey: "master",
      languages: [null, null, "eng"],
    });
    const more = retag(hand, ["eng", null, "eng"], keep);
    expect(more).toMatchObject({ actions: ["keep", "combine", "combine"], defaultKey: "master" });
    expect(editError(dual, more)).toBeNull();

    const one = retag(hand, ["eng", "jpn", "eng"], keep);
    expect(one).toMatchObject({ actions: ["keep", "remove", "combine"], defaultKey: "master" });
    expect(editError(dual, one)).toBe("Mark two or more tracks to combine");

    const none = retag(hand, ["eng", "jpn", "jpn"], keep);
    expect(none).toMatchObject({ actions: ["keep", "remove", "remove"], defaultKey: null });
    expect(editError(dual, none)).toBeNull();
  });

  it("refuses a combined-track default with nothing combined", () => {
    expect(editError(dual, edit(dual, { defaultKey: "master" }))).toBe(
      "Mark two or more tracks to combine",
    );
  });

  it("leaves hand edits alone otherwise", () => {
    const hand = edit(untagged, { actions: ["remove", "keep"], languages: [null, "eng"] });
    expect(refill(untagged, tagged, hand, rules)).toBe(hand);
    const none: AllRule = { defaultLanguage: null, keepOnly: null, combineAll: false };
    expect(refill(untagged, plain, tagged, none)).toBe(tagged);
  });
});

describe("applyRule", () => {
  const groups = groupFiles([
    file("a", "jpn*", "eng"),
    file("b", "jpn*", "eng", "eng:Commentary"),
    file("c", "jpn*", "kor"),
  ]);
  const [dual, commentary, korean] = [
    groups.find((g) => g.files[0]!.path === "a")!,
    groups.find((g) => g.files[0]!.path === "b")!,
    groups.find((g) => g.files[0]!.path === "c")!,
  ];
  const rule = (patch: Partial<AllRule>): AllRule => ({
    defaultLanguage: null,
    keepOnly: null,
    combineAll: false,
    ...patch,
  });

  it("fills the default with the main track of the language and lists files without it", () => {
    const { edits, without } = applyRule(groups, {}, rule({ defaultLanguage: "eng" }));
    expect(dual.labels[edits[dual.id]!.defaultKey as number]).toBe("English");
    expect(commentary.labels[edits[commentary.id]!.defaultKey as number]).toBe("English");
    expect(edits[korean.id]).toEqual(initialEdit(korean));
    expect(without).toEqual(["c"]);
  });

  it("keeps every track of one language and leaves a group without it unchanged", () => {
    const { edits, without } = applyRule(groups, {}, rule({ keepOnly: "eng" }));
    expect(edits[commentary.id]!.actions).toEqual(["remove", "keep", "keep"]);
    expect(edits[korean.id]!.actions).toEqual(["keep", "keep"]);
    expect(without).toEqual(["c"]);
  });

  it("matches an untagged track by the tag chosen for it, and keeps that tag", () => {
    const untagged = only(groupFiles([file("u", "jpn*", "-")]));
    const tagged = edit(untagged, { languages: [null, "eng"] });
    const { edits, without } = applyRule(
      [untagged],
      { [untagged.id]: tagged },
      rule({ defaultLanguage: "eng" }),
    );
    expect(edits[untagged.id]).toEqual({ ...tagged, defaultKey: 1 });
    expect(without).toEqual([]);
  });

  it("replaces hand edits of actions and default, never chosen tags", () => {
    const hand = edit(dual, {
      actions: ["remove", "keep"],
      defaultKey: 1,
      languages: ["fre", null],
    });
    const { edits } = applyRule(groups, { [dual.id]: hand }, rule({}));
    expect(edits[dual.id]).toEqual({ ...initialEdit(dual), languages: ["fre", null] });
  });

  it("marks every track of every group for combining", () => {
    const { edits, without } = applyRule(groups, {}, rule({ combineAll: true }));
    expect(edits[dual.id]).toEqual({ ...initialEdit(dual), actions: ["combine", "combine"] });
    expect(edits[commentary.id]!.actions).toEqual(["combine", "combine", "combine"]);
    expect(edits[korean.id]!.actions).toEqual(["combine", "combine"]);
    expect(without).toEqual([]);
  });
});

describe("combining", () => {
  const layers = only(
    groupFiles([file("a", "kor*", "kor", "kor"), file("b", "kor*", "kor", "kor")]),
  );
  const all = edit(layers, { actions: ["combine", "combine", "combine"] });

  it("sends the marked tracks and leaves the default to follow them", () => {
    expect(changesFor(layers, all)[0]).toMatchObject({
      combine: [0, 1, 2],
      remove: [],
      default: null,
      languages: {},
    });
  });

  it("needs two or more tracks", () => {
    const one = edit(layers, { actions: ["combine", "keep", "keep"] });
    expect(editError(layers, one)).toBe("Mark two or more tracks to combine");
    expect(changesFor(layers, one)).toEqual([]);
  });

  it("says what is mixed and that the combined track is the default", () => {
    expect(resultLabels(layers, all)).toEqual(["Combined (1+2+3) ★"]);
    expect(editSummary(layers, all)).toBe("combine Korean 1, 2, 3 · default → Combined");
    expect(confirmLine(layers, all)).toBe(
      "2 files: combine Korean 1, 2, 3 into one track. The combined track is the default",
    );
  });

  it("sends a picked combined track as the master default", () => {
    const picked = { ...all, defaultKey: "master" as const };
    expect(changesFor(layers, picked)[0]).toMatchObject({ default: "master" });
    expect(confirmLine(layers, picked)).toBe(
      "2 files: combine Korean 1, 2, 3 into one track, make the combined track the default",
    );
    expect(editSummary(layers, picked)).toBe("combine Korean 1, 2, 3 · default → Combined");
  });

  it("treats a default picked on a mixed track as the master", () => {
    const picked = { ...all, defaultKey: 1 };
    expect(editError(layers, picked)).toBeNull();
    expect(changesFor(layers, picked)[0]).toMatchObject({ default: "master" });
    expect(confirmLine(layers, picked)).toContain("make the combined track the default");
  });

  const dual = only(
    groupFiles([
      file("a", "eng", "jpn*", "jpn:Commentary"),
      file("b", "eng*", "jpn", "jpn:Commentary"),
    ]),
  );
  const jpn = keyOf(dual, "Japanese");
  const mixJapanese = edit(dual, {
    actions: dual.keys.map((_, k) => (k === keyOf(dual, "English") ? "keep" : "combine")),
  });

  it("counts which track ends up default when the files differ", () => {
    expect(changesFor(dual, mixJapanese).map((c) => c.default)).toEqual([null, null]);
    expect(confirmLine(dual, mixJapanese)).toBe(
      "2 files: combine Japanese, Japanese “Commentary” into one track. " +
        "Default: the combined track in 1 file, English in 1",
    );
    expect(editSummary(dual, mixJapanese)).toBe(
      "combine Japanese, Japanese “Commentary” · default: Combined in 1, English in 1",
    );
    expect(resultLabels(dual, mixJapanese)).toEqual([
      "English",
      "Combined (Japanese + Japanese “Commentary”)",
    ]);
  });

  it("says when no track is marked default", () => {
    const unflagged = only(groupFiles([file("a", "jpn", "eng", "kor")]));
    const mixed = edit(unflagged, { actions: ["keep", "combine", "combine"] });
    expect(confirmLine(unflagged, mixed)).toBe(
      "1 file: combine English, Korean into one track. No track is marked default",
    );
    expect(resultLabels(unflagged, mixed)).toEqual(["Japanese", "Combined (English + Korean)"]);
  });

  it("hands a removed default to the combined track when it comes next", () => {
    const group = only(groupFiles([file("a", "jpn*", "eng", "eng:Commentary")]));
    const chosen = edit(group, { actions: ["remove", "combine", "combine"] });
    expect(changesFor(group, chosen)[0]).toMatchObject({
      remove: [0],
      combine: [1, 2],
      default: "master",
    });
    expect(confirmLine(group, chosen)).toBe(
      "1 file: combine English, English “Commentary” into one track, remove Japanese. " +
        "The combined track is the default",
    );
  });

  it("puts the combined track where the first mixed one was", () => {
    const group = only(groupFiles([file("a", "jpn*", "eng", "kor")]));
    const chosen = edit(group, { actions: ["keep", "combine", "combine"] });
    expect(resultLabels(group, chosen)).toEqual(["Japanese ★", "Combined (English + Korean)"]);
    expect(confirmLine(group, chosen)).toBe(
      "1 file: combine English, Korean into one track. Japanese is the default",
    );
  });

  it("names the one default left where a file flagged several", () => {
    const two = only(
      groupFiles([file("a", "jpn*", "eng*", "kor"), file("b", "jpn*", "eng", "kor")]),
    );
    const drop = edit(two, { actions: ["keep", "keep", "remove"] });
    expect(changesFor(two, drop).map((c) => c.default)).toEqual([null, null]);
    expect(confirmLine(two, drop)).toBe(
      "2 files: remove Korean. Japanese stays the default in 1 file",
    );
    expect(editSummary(two, drop)).toBe("remove Korean · Japanese stays the default in 1 file");
    expect(resultLabels(two, drop)).toEqual(["Japanese ★", "English"]);

    const gone = edit(two, { actions: ["remove", "keep", "keep"] });
    expect(confirmLine(two, gone)).toBe(
      "2 files: remove Japanese. English becomes the default in 1 file, " +
        "English stays the default in 1 file",
    );
  });

  it("warns only when the mixed tracks differ in language", () => {
    expect(mixWarning(layers, all)).toBe("");
    expect(mixWarning(dual, mixJapanese)).toBe("");
    const both = edit(dual, { actions: dual.keys.map(() => "combine") });
    expect(mixWarning(dual, both)).toMatch(/^2 files mix languages: English and Japanese /);
    const tagged = { ...both, languages: dual.keys.map((_, k) => (k === jpn ? null : "jpn")) };
    expect(mixWarning(dual, tagged)).toBe("");
  });
});
