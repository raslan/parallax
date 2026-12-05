// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DESKTOP_QUERY, useIsDesktop } from "./useIsDesktop";

const css = readFileSync(resolve(__dirname, "../index.css"), "utf8").replace(/\s+/g, " ");

function stubMatchMedia(matches: boolean) {
  const matchMedia = vi.fn((query: string) => ({
    matches,
    media: query,
    addEventListener() {},
    removeEventListener() {},
  }));
  vi.stubGlobal("matchMedia", matchMedia);
  return matchMedia;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("useIsDesktop", () => {
  it.each([true, false])("answers what the desktop query matches (%s)", (matches) => {
    const matchMedia = stubMatchMedia(matches);
    const { result } = renderHook(() => useIsDesktop());
    expect(result.current).toBe(matches);
    expect(matchMedia).toHaveBeenCalledWith(DESKTOP_QUERY);
  });

  // The stylesheet cannot import the constant; if the two part ways a screen gets two
  // navigations, or none.
  it("is the query behind the md: and max-md: variants", () => {
    expect(css).toContain(`@custom-variant md { @media ${DESKTOP_QUERY} { @slot; } }`);
    expect(css).toContain(
      "@custom-variant max-md { @media not ((min-width: 768px) and ((min-height: 501px) or (pointer: fine))) { @slot; } }",
    );
  });

  // A phone's file rows are stacked by the same query, and so is any list too narrow for columns.
  it("is also what stacks a file list's rows, alongside the list's own width", () => {
    expect(css).toContain(
      "@custom-variant stacked { @media not ((min-width: 768px) and ((min-height: 501px) or (pointer: fine))) { @slot; } @container filelist (width < 40rem) { @slot; } }",
    );
  });
});
