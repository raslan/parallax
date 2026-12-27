// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";

const start = vi.hoisted(() => vi.fn());

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    observatoryApi: { data: () => Promise.resolve({ favorites: [], aliases: [], covers: [] }) },
    api: {
      ...actual.api,
      getLibraryFolders: () =>
        Promise.resolve([
          { id: 1, name: "Talks", path: "/media/talks", libraries: [{ kind: "audio", id: 10 }] },
        ]),
      getCatalogue: () =>
        Promise.resolve([
          {
            id: 1,
            kind: "audio",
            library_id: 10,
            rel_path: "top.mp3",
            name: "top.mp3",
            size: 100,
            has_thumbnail: false,
            has: [],
            missing: [],
          },
        ]),
      getJobs: () => Promise.resolve([]),
    },
    audioLibrariesApi: {
      ...actual.audioLibrariesApi,
      listLibraries: () =>
        Promise.resolve([{ id: 10, name: "Talks", path: "/media/talks", file_count: 1 }]),
    },
    audioToolboxApi: { start: (body: unknown) => start(body) as unknown },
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

import { AudioToolbox } from "./AudioToolbox";

beforeEach(() => {
  localStorage.clear();
  start.mockReset();
  start.mockResolvedValue({ job_id: 5 });
});
afterEach(cleanup);

it("sends Repair audio as a fix of its own", async () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/audio-toolbox"]}>
        <AudioToolbox />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByText("top.mp3"));
  fireEvent.keyDown(screen.getByRole("button", { name: "Add fix" }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitem", { name: "Repair audio" }));
  fireEvent.click(screen.getByRole("button", { name: "Fix" }));
  await waitFor(() => expect(start).toHaveBeenCalled());
  expect(start.mock.calls[0]![0]).toMatchObject({
    file_ids: [1],
    repair_audio: true,
    normalize: false,
  });
});
