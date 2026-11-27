import { describe, expect, it } from "vitest";
import {
  countGoingClips,
  liveClipAsk,
  liveClipConfirmNote,
  liveClipDeletedNote,
  liveClipNote,
} from "./liveClips";

const clip = (shared: boolean) => ({ clip_name: "x", clip_size: 1, shared });

describe("liveClipAsk", () => {
  it("is the counted note for going clips when ready", () => {
    expect(liveClipAsk([1, 2], { 1: clip(false), 2: clip(false) }, true)).toBe(liveClipNote(2));
  });
  it("is empty for none, only shared clips, or a lookup that is not ready", () => {
    expect(liveClipAsk([1], {}, true)).toBe("");
    expect(liveClipAsk([1], { 1: clip(true) }, true)).toBe("");
    expect(liveClipAsk([1], { 1: clip(false) }, false)).toBe("");
  });
});

describe("liveClipDeletedNote", () => {
  it("phrases the clips as deleted", () => {
    expect(liveClipDeletedNote(0)).toBe("");
    expect(liveClipDeletedNote(1)).toBe("1 of these is a Live Photo; its clip is deleted with it.");
    expect(liveClipDeletedNote(3)).toBe(
      "3 of these are Live Photos; their clips are deleted with them.",
    );
  });
});

describe("liveClipConfirmNote", () => {
  it("warns without a count when the lookup is not ready", () => {
    expect(liveClipConfirmNote(0, false)).toBe("Any Live Photo clips beside these go with them.");
    expect(liveClipConfirmNote(2, false)).toBe("Any Live Photo clips beside these go with them.");
  });
  it("uses the counted note when ready", () => {
    expect(liveClipConfirmNote(2, true)).toBe(liveClipNote(2));
  });
  it("is empty when ready and none", () => {
    expect(liveClipConfirmNote(0, true)).toBe("");
  });
});

describe("countGoingClips", () => {
  it("counts only unshared clips among the given ids", () => {
    const clips = {
      1: { clip_name: "a", clip_size: 1, shared: false },
      2: { clip_name: "b", clip_size: 1, shared: true },
      3: { clip_name: "c", clip_size: 1, shared: false },
    };
    expect(countGoingClips([1, 2, 4], clips)).toBe(1);
  });
});

describe("liveClipNote", () => {
  it("is empty for none", () => {
    expect(liveClipNote(0)).toBe("");
  });
  it("uses singular wording for one", () => {
    expect(liveClipNote(1)).toBe("1 of these is a Live Photo; its clip goes with it.");
  });
  it("uses plural wording for many", () => {
    expect(liveClipNote(3)).toBe("3 of these are Live Photos; their clips go with them.");
  });
});
