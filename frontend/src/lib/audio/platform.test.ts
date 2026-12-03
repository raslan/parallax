// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { canSetVolume } from "./platform";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("canSetVolume", () => {
  it("is true where the volume that was set reads back", () => {
    expect(canSetVolume()).toBe(true);
  });

  it("is false where the platform keeps the volume at full, as iOS does", () => {
    vi.spyOn(HTMLMediaElement.prototype, "volume", "get").mockReturnValue(1);
    expect(canSetVolume()).toBe(false);
  });
});
