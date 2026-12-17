// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, waitFor } from "@testing-library/react";

vi.mock("@/lib/api", () => ({ api: { fsBrowse: vi.fn() } }));
vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);

import { api } from "@/lib/api";
import { DirPicker } from "./DirPicker";

afterEach(cleanup);

describe("DirPicker", () => {
  it("opens at the nearest folder that exists when the start is missing", async () => {
    vi.mocked(api.fsBrowse).mockImplementation(async (path: string) => {
      if (path === "/media") return { path: "/media", parent: "/", dirs: ["movies"] };
      throw new Error("Not a directory");
    });
    render(<DirPicker initialPath="/media/shows/deep" onSelect={() => {}} onClose={() => {}} />);

    await waitFor(() => expect(screen.getAllByText("/media").length).toBeGreaterThan(0));
    expect(vi.mocked(api.fsBrowse).mock.calls.map((c) => c[0])).toEqual([
      "/media/shows/deep",
      "/media/shows",
      "/media",
    ]);
  });
});
