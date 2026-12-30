// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { imageFields } from "@/lib/imageFields";
import { patchSection } from "@/lib/place";
import { videoFields } from "@/lib/videoFields";
import { useShellPlace } from "./useShellPlace";

const video = () => renderHook(() => useShellPlace("video", videoFields));

describe("useShellPlace", () => {
  it("keeps filters and the name search between the pages of one section", () => {
    const files = video();
    act(() => {
      const id = files.result.current.builder.addClause("size")!;
      files.result.current.builder.updateClause(id, { value: 500 });
    });
    act(() => files.result.current.setSearch("cat"));
    files.unmount();

    const compress = video();
    expect(compress.result.current.search).toBe("cat");
    expect(compress.result.current.builder.clauses).toMatchObject([
      { fieldKey: "size", value: 500 },
    ]);
    act(() =>
      compress.result.current.builder.removeClause(compress.result.current.builder.clauses[0]!.id),
    );
    expect(video().result.current.builder.clauses).toEqual([]);
  });

  it("keeps video and image filters apart", () => {
    const files = video();
    act(() => void files.result.current.builder.addClause("size"));
    const images = renderHook(() => useShellPlace("image", imageFields));
    expect(images.result.current.builder.clauses).toEqual([]);
  });

  it("drops a stored filter whose field or operator no longer exists", () => {
    const base = { value: 1, joinToNext: "AND" as const };
    patchSection("video", {
      clauses: [
        { ...base, id: "1", fieldKey: "gone", operator: "gt" },
        { ...base, id: "2", fieldKey: "size", operator: "regex" },
        { ...base, id: "3", fieldKey: "size", operator: "gt" },
      ],
    });
    expect(video().result.current.builder.clauses.map((c) => c.id)).toEqual(["3"]);
  });
});
