// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import type { CatalogueRow } from "@/types/catalogue";

const calls = vi.hoisted(() => ({ catalogue: vi.fn(), heavy: vi.fn(), start: vi.fn() }));

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    observatoryApi: { data: () => Promise.resolve({ favorites: [], aliases: [], covers: [] }) },
    api: {
      ...actual.api,
      getLibraryFolders: () =>
        Promise.resolve([
          { id: 1, name: "Movies", path: "/media/movies", libraries: [{ kind: "video", id: 10 }] },
        ]),
      getLibraries: () =>
        Promise.resolve([{ id: 10, name: "Movies", path: "/media/movies", file_count: 2 }]),
      getCatalogue: (...a: unknown[]) => calls.catalogue(...a) as unknown,
      getCatalogueHeavy: (...a: unknown[]) => calls.heavy(...a) as unknown,
      getJobs: () => Promise.resolve([]),
    },
    toolboxApi: { start: (body: unknown) => calls.start(body) as unknown },
  };
});
vi.mock("@/hooks/useLiveFiles", () => ({ useLiveFiles: () => {} }));
vi.mock("@/components/VirtualizedGrid", () => ({
  VirtualizedGrid: <T,>({
    items,
    renderItem,
  }: {
    items: T[];
    renderItem: (i: T) => React.ReactNode;
  }) => (
    <div>
      {items.map((i, n) => (
        <div key={n}>{renderItem(i)}</div>
      ))}
    </div>
  ),
}));

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal("ResizeObserver", ResizeObserverStub);

import { Toolbox } from "./Toolbox";

const row = (id: number, rel_path: string): CatalogueRow => ({
  id,
  kind: "video",
  library_id: 10,
  rel_path,
  name: rel_path.split("/").pop() ?? rel_path,
  size: 100,
  codec: "h264",
  scanned: true,
  status: "done",
  has_thumbnail: false,
  has: [],
  missing: [],
});

function renderPage(url: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[url]}>
        <Toolbox />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  localStorage.clear();
  calls.catalogue.mockReset();
  calls.heavy.mockReset();
  calls.catalogue.mockResolvedValue([row(1, "top.mp4"), row(2, "sub/deep.mp4")]);
  calls.heavy.mockResolvedValue([{ id: 1, audio_tracks: [] }]);
  calls.start.mockReset();
  calls.start.mockResolvedValue({ job_id: 5 });
});
afterEach(cleanup);

describe("Toolbox on the browse shell", () => {
  it("opens the single library straight in, with no library picker of its own", async () => {
    renderPage("/toolbox");
    expect(await screen.findByText("top.mp4")).toBeTruthy();
    expect(screen.queryByRole("combobox", { name: "Library" })).toBeNull();
    expect(screen.queryByText("deep.mp4")).toBeNull();
    expect(screen.getByRole("link", { name: /sub/ })).toBeTruthy();
  });

  it("needs no heavy values", async () => {
    renderPage("/toolbox");
    await screen.findByText("top.mp4");
    expect(calls.heavy).not.toHaveBeenCalled();
  });

  it("sends Repair audio as a fix of its own", async () => {
    renderPage("/toolbox");
    await screen.findByText("top.mp4");
    fireEvent.click(await screen.findByRole("button", { name: "Select top.mp4" }));
    fireEvent.keyDown(screen.getByRole("button", { name: "Add fix" }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Repair audio" }));
    fireEvent.click(screen.getByRole("button", { name: /^(Apply|Fix|Run)/ }));
    await waitFor(() => expect(calls.start).toHaveBeenCalled());
    expect(calls.start.mock.calls[0]![0]).toMatchObject({
      file_ids: [1],
      repair_audio: true,
      normalize: false,
    });
  });

  it("selects only what is in view", async () => {
    renderPage("/toolbox");
    await screen.findByText("top.mp4");
    fireEvent.click(await screen.findByRole("button", { name: "Select top.mp4" }));
    await waitFor(() => expect(screen.getByText(/1 selected/)).toBeTruthy());
    expect(screen.getByRole("button", { name: "Select all" }).hasAttribute("disabled")).toBe(true);
  });
});
