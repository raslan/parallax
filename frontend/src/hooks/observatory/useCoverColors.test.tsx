// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { observatoryApi } from "@/lib/api";
import { observatoryWrapper } from "@/test/observatoryWrapper";
import type { ObsFolder } from "@/types/observatory";
import { useCoverColors } from "./useCoverColors";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const folder = (relPath: string, over: Partial<ObsFolder> = {}): ObsFolder => ({
  relPath,
  name: relPath,
  alias: null,
  cover: `${relPath}/x.jpg`,
  coverPicked: false,
  color: null,
  counts: { video: 0, image: 1, audio: 0, folders: 0 },
  inside: { video: 0, image: 1, audio: 0 },
  ...over,
});

describe("useCoverColors", () => {
  it("fills in the colour of a folder whose cover was chosen by the server", async () => {
    const ask = vi.spyOn(observatoryApi, "coverColor").mockResolvedValue({ color: "#aabbcc" });
    const folders = [folder("a")];
    const { result } = renderHook(() => useCoverColors(folders, 1), {
      wrapper: observatoryWrapper().wrapper,
    });
    await waitFor(() => expect(result.current[0]?.color).toBe("#aabbcc"));
    expect(ask).toHaveBeenCalledWith("a", "a/x.jpg", 1);
  });

  it("leaves a picked cover, a known colour and a folder with no cover alone", async () => {
    const ask = vi.spyOn(observatoryApi, "coverColor");
    const folders = [
      folder("p", { coverPicked: true, color: "#111111" }),
      folder("k", { color: "#222222" }),
      folder("n", { cover: null }),
    ];
    const { result } = renderHook(() => useCoverColors(folders, 1), {
      wrapper: observatoryWrapper().wrapper,
    });
    expect(result.current.map((f) => f.color)).toEqual(["#111111", "#222222", null]);
    expect(ask).not.toHaveBeenCalled();
  });
});
