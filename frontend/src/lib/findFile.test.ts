import { describe, expect, it } from "vitest";
import { stepFound } from "./findFile";

describe("stepFound", () => {
  it("steps from where the file is now, going round at either end", () => {
    expect(stepFound([5, 6, 7], { id: 5, at: 2 }, 1)).toEqual({ id: 6, at: 1 });
    expect(stepFound([5, 6, 7], { id: 7, at: 2 }, 1)).toEqual({ id: 5, at: 0 });
    expect(stepFound([5, 6, 7], { id: 5, at: 0 }, -1)).toEqual({ id: 7, at: 2 });
  });
  it("skips no match when the last one found has left the list", () => {
    expect(stepFound([5, 7], { id: 6, at: 1 }, 1)).toEqual({ id: 7, at: 1 });
    expect(stepFound([5, 7], { id: 6, at: 1 }, -1)).toEqual({ id: 5, at: 0 });
    expect(stepFound([5], { id: 6, at: 1 }, 1)).toEqual({ id: 5, at: 0 });
  });
  it("starts at the first match, and has nowhere to go with none", () => {
    expect(stepFound([5, 6], null, 1)).toEqual({ id: 5, at: 0 });
    expect(stepFound([], { id: 5, at: 0 }, 1)).toBeNull();
  });
});
