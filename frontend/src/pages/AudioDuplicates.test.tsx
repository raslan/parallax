// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { ConfirmProvider } from "@/components/ConfirmProvider";
import { AudioDuplicates } from "./AudioDuplicates";

const calls = vi.hoisted(() => ({ find: vi.fn(), busy: new Set<number>() }));

const row = (id: number, name: string) => ({
  id,
  kind: "audio",
  library_id: 9,
  rel_path: name,
  name,
  size: 10,
  codec: "mp3",
  duration: 60,
  scanned: true,
  status: "done",
  has_thumbnail: false,
  has: [],
  missing: [],
});

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    observatoryApi: { data: () => Promise.resolve({ favorites: [], aliases: [], covers: [] }) },
    api: {
      ...actual.api,
      getLibraryFolders: () =>
        Promise.resolve([
          { id: 1, name: "Talks", path: "/media/talks", libraries: [{ kind: "audio", id: 9 }] },
        ]),
      getCatalogue: () => Promise.resolve([row(1, "one.mp3"), row(2, "two.mp3")]),
      getCatalogueHeavy: () =>
        Promise.resolve([
          { id: 1, shared_audio: "[[2,1]]" },
          { id: 2, shared_audio: "[[1,1]]" },
        ]),
      getJobs: () => Promise.resolve([]),
    },
    audioLibrariesApi: {
      ...actual.audioLibrariesApi,
      listLibraries: () =>
        Promise.resolve([{ id: 9, name: "Talks", path: "/media/talks", file_count: 2 }]),
    },
    audioDuplicatesApi: { findDuplicates: (...a: unknown[]) => calls.find(...a) as unknown },
  };
});
vi.mock("@/hooks/useLiveFiles", () => ({ useLiveFiles: vi.fn() }));
vi.mock("@/hooks/useBusyIds", () => ({ useBusyIds: () => calls.busy }));
vi.mock("@/hooks/useFileJob", () => ({
  useFileJob: (_kind: string, id: number) =>
    calls.busy.has(id) ? { phase: "queued", before: { size: 10, codec: null } } : undefined,
}));
vi.mock("@/hooks/useMediaQuery", () => ({ useMediaQuery: (q: string) => q.includes("min-width") }));
vi.mock("@/components/VideoPlayerModal", () => ({
  VideoPlayerModal: ({ file }: { file: { filename: string } }) => (
    <div>Playing {file.filename}</div>
  ),
}));
// jsdom has no workers: the same function runs inline.
vi.mock("@/hooks/useWorkerRequest", async () => {
  const { clusterAudioDuplicates } = await import("@/lib/clusterAudioDuplicates");
  return {
    useWorkerRequest: (
      _create: unknown,
      r: { files: never[]; criteria: Parameters<typeof clusterAudioDuplicates>[1] },
    ) => ({
      response: { groups: clusterAudioDuplicates(r.files, r.criteria) },
      answered: r,
      pending: false,
    }),
  };
});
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
vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem("parallax-browse-scope:audio", "all");
  calls.busy = new Set();
  calls.find.mockResolvedValue({ job_id: 3 });
});
afterEach(cleanup);

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <ConfirmProvider>
        <MemoryRouter initialEntries={["/audio-duplicates?lib=1"]}>
          <AudioDuplicates />
        </MemoryRouter>
      </ConfirmProvider>
    </QueryClientProvider>,
  );
}

const box = (name: string) => screen.findByRole("checkbox", { name: `Select ${name}` });

describe("AudioDuplicates", () => {
  it("ticks every copy but the keeper, and a row click only plays", async () => {
    renderPage();
    const two = await box("two.mp3");
    expect(two.getAttribute("aria-checked")).toBe("true");
    expect((await box("one.mp3")).getAttribute("aria-checked")).toBe("false");
    fireEvent.click(screen.getByText("two.mp3"));
    expect(await screen.findByText("Playing two.mp3")).toBeTruthy();
    expect(two.getAttribute("aria-checked")).toBe("true");
  });

  it("never ticks a file a job holds", async () => {
    calls.busy = new Set([2]);
    renderPage();
    await box("one.mp3");
    expect(screen.queryByRole("checkbox", { name: "Select two.mp3" })).toBeNull();
    expect(screen.getByText("Queued")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Delete" }).hasAttribute("disabled")).toBe(true);
  });

  it("runs Find duplicates from the row, with no selection", async () => {
    renderPage();
    await box("two.mp3");
    fireEvent.click(screen.getByRole("button", { name: "None" }));
    fireEvent.click(screen.getByRole("button", { name: "Find duplicates" }));
    await vi.waitFor(() => expect(calls.find).toHaveBeenCalled());
  });
});
