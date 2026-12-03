// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { playsHev1 } from "./videoSupport";

describe("playsHev1", () => {
  afterEach(() => vi.restoreAllMocks());

  it.each([
    ["", false],
    ["maybe", true],
    ["probably", true],
  ] as const)("reads the browser's answer %j", (answer, expected) => {
    const ask = vi.spyOn(HTMLMediaElement.prototype, "canPlayType").mockReturnValue(answer);
    expect(playsHev1()).toBe(expected);
    expect(ask).toHaveBeenCalledWith(expect.stringContaining('codecs="hev1.'));
  });
});
