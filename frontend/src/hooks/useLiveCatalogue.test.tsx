// @vitest-environment jsdom
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { LIVE_CATALOGUE_WINDOW_MS, useLiveCatalogue } from "./useLiveCatalogue";

const stream = vi.hoisted(() => ({
  onChange: (() => {}) as () => void,
  args: [] as unknown[],
}));
vi.mock("@/hooks/useLiveFiles", () => ({
  useLiveFiles: (kind: string, id: number | null, onChange: () => void) => {
    stream.args = [kind, id];
    stream.onChange = onChange;
  },
}));

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function setup(libraryId: number | null) {
  const client = new QueryClient();
  const invalidate = vi.spyOn(client, "invalidateQueries");
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const view = renderHook(() => useLiveCatalogue("video", libraryId), { wrapper });
  return { invalidate, view };
}

describe("useLiveCatalogue", () => {
  it("listens to the open library's changes only", () => {
    setup(4);
    expect(stream.args).toEqual(["video", 4]);
  });

  it("reads the rows once for a burst of changes, after the window", () => {
    const { invalidate } = setup(4);
    for (let i = 0; i < 20; i++) stream.onChange();
    expect(invalidate).not.toHaveBeenCalled();

    vi.advanceTimersByTime(LIVE_CATALOGUE_WINDOW_MS);
    expect(invalidate).toHaveBeenCalledTimes(2);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["catalogue"] });
    // A file renamed on disk keeps its star, so the stars are read again with the rows.
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["observatory", "data"] });
  });

  it("starts a new window for a change after the last read", () => {
    const { invalidate } = setup(4);
    stream.onChange();
    vi.advanceTimersByTime(LIVE_CATALOGUE_WINDOW_MS);
    stream.onChange();
    vi.advanceTimersByTime(LIVE_CATALOGUE_WINDOW_MS);
    expect(invalidate).toHaveBeenCalledTimes(4);
  });

  it("does not read after the page is gone", () => {
    const { invalidate, view } = setup(4);
    stream.onChange();
    view.unmount();
    vi.advanceTimersByTime(LIVE_CATALOGUE_WINDOW_MS * 2);
    expect(invalidate).not.toHaveBeenCalled();
  });
});
