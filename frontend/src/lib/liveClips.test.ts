import { describe, expect, it } from "vitest";
import { countGoingClips, liveClipNote } from "./liveClips";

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
