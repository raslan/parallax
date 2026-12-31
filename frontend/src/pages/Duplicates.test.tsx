// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import type { CatalogueRow } from "@/types/catalogue";
import type { DuplicateCriteria } from "@/types/duplicate";
import type { VideoFile } from "@/types/file";

const calls = vi.hoisted(() => ({
  heavy: vi.fn(),
  find: vi.fn(),
  jobs: [] as unknown[],
  busy: new Set<number>(),
  live: { onChange: () => {} },
  rows: [] as CatalogueRow[],
  /** The criteria the shown groups are still of, while new ones are worked out. */
  stillOn: null as DuplicateCriteria | null,
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    observatoryApi: {
      data: () =>
        Promise.resolve({
          favorites: [{ path: "a.mkv", createdAt: "" }],
          aliases: [],
          covers: [],
        }),
      matchFavorites: () => Promise.resolve({ favorites: [] }),
    },
    api: {
      ...actual.api,
      getLibraryFolders: () =>
        Promise.resolve([
          { id: 1, name: "Movies", path: "/media/movies", libraries: [{ kind: "video", id: 10 }] },
        ]),
      getLibraries: () =>
        Promise.resolve([{ id: 10, name: "Movies", path: "/media/movies", file_count: 2 }]),
      getCatalogue: () => Promise.resolve(calls.rows),
      deleteDuplicates: (_library: number, ids: number[]) => {
        calls.rows = calls.rows.filter((r) => !ids.includes(r.id));
        return Promise.resolve();
      },
      getCatalogueHeavy: (...a: unknown[]) => calls.heavy(...a) as unknown,
      findDuplicates: (...a: unknown[]) => calls.find(...a) as unknown,
      getJobs: () => Promise.resolve(calls.jobs),
    },
  };
});
vi.mock("@/hooks/useLiveFiles", () => ({
  useLiveFiles: (_kind: string, _id: number, onChange: () => void) => {
    calls.live.onChange = onChange;
  },
}));
vi.mock("@/hooks/useBusyIds", () => ({ useBusyIds: () => calls.busy }));
vi.mock("@/hooks/useFileJob", () => ({
  useFileJob: (_kind: string, id: number) =>
    calls.busy.has(id) ? { phase: "queued", before: { size: 10, codec: null } } : undefined,
}));
vi.mock("@/hooks/useMediaQuery", () => ({ useMediaQuery: (q: string) => q.includes("min-width") }));
vi.mock("@/components/VideoPlayerModal", () => ({
  VideoPlayerModal: ({ file }: { file: VideoFile }) => <div>Playing {file.filename}</div>,
}));
// jsdom has no workers: the same function runs inline.
vi.mock("@/hooks/useClusterDuplicates", async () => {
  const { clusterDuplicates } = await import("@/lib/clusterDuplicates");
  return {
    useClusterDuplicates: (...[files, asked]: Parameters<typeof clusterDuplicates>) => {
      const criteria = calls.stillOn ?? asked;
      return {
        groups: files.length ? clusterDuplicates(files, criteria) : [],
        groupedBy: criteria,
        isComputing: calls.stillOn !== null,
      };
    },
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

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal("ResizeObserver", ResizeObserverStub);

import { ConfirmProvider } from "@/components/ConfirmProvider";
import { api } from "@/lib/api";
import { defaultCriteria } from "@/lib/duplicateCriteria";
import { Duplicates } from "./Duplicates";

function row(id: number, rel_path: string): CatalogueRow {
  return {
    id,
    kind: "video",
    library_id: 10,
    rel_path,
    name: rel_path.split("/").pop() ?? rel_path,
    size: 10,
    codec: "h264",
    duration: 60,
    scanned: true,
    status: "done",
    has_thumbnail: false,
    has: [],
    missing: [],
  };
}

function renderPage(url: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ConfirmProvider>
        <MemoryRouter initialEntries={[url]}>
          <Duplicates />
        </MemoryRouter>
      </ConfirmProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  localStorage.clear();
  calls.heavy.mockReset();
  calls.find.mockReset();
  calls.heavy.mockResolvedValue([]);
  calls.find.mockResolvedValue({ job_id: 5, message: "ok" });
  calls.heavy.mockResolvedValue([
    { id: 1, phash: "5" },
    { id: 2, phash: "5" },
    { id: 3, phash: "5" },
  ]);
  calls.jobs = [];
  calls.stillOn = null;
  calls.busy = new Set();
  calls.rows = [row(1, "a.mkv"), row(2, "sub/b.mkv")];
});
afterEach(cleanup);

describe("Duplicates on the shell", () => {
  it("offers each copy's actions on a button and asks for the hash values", async () => {
    localStorage.setItem("parallax-browse-scope:video", "all");
    renderPage("/duplicates");
    expect(await screen.findAllByRole("button", { name: "More actions" })).toHaveLength(2);
    expect(calls.heavy).toHaveBeenCalledWith(1, "video", [
      "phash",
      "phash_frames",
      "byte_hash",
      "shared_audio",
    ]);
  });

  it("marks an Observatory favorite in its duplicate group", async () => {
    localStorage.setItem("parallax-browse-scope:video", "all");
    renderPage("/duplicates");
    await screen.findAllByRole("button", { name: "More actions" });
    expect(screen.getAllByRole("img", { name: "Observatory favorite" })).toHaveLength(1);
  });

  it("extracts for the open folder and scope", async () => {
    localStorage.setItem("parallax-browse-scope:video", "folder");
    renderPage("/duplicates?path=sub");
    const extract = await screen.findByRole("button", { name: "Extract" });
    await waitFor(() => expect(extract.hasAttribute("disabled")).toBe(false));
    fireEvent.click(extract);
    await waitFor(() => expect(calls.find).toHaveBeenCalled());
    const args = calls.find.mock.calls[0] as unknown[];
    expect(args[0]).toBe(10);
    expect(args[2]).toEqual({ folder: "sub", recurse: false });
  });
});

const box = (name: string) => screen.findByRole("checkbox", { name: `Select ${name}` });
const ticked = (el: HTMLElement) => el.getAttribute("aria-checked") === "true";
const remove = (name: string) =>
  fireEvent.click(screen.getByRole("button", { name: `Remove ${name}` }));

describe("what is ticked for deletion", () => {
  beforeEach(() => localStorage.setItem("parallax-browse-scope:video", "all"));

  it("every copy but the keeper, with the counts and the delete button", async () => {
    renderPage("/duplicates");
    expect(ticked(await box("b.mkv"))).toBe(true);
    expect(ticked(await box("a.mkv"))).toBe(false);
    expect(screen.getByRole("status").textContent).toBe("1 group · 1 selected · 10.0 B to recover");
    expect(screen.getByRole("button", { name: "Delete 1" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Select" })).toBeNull();
    expect(screen.queryByRole("button", { name: "All" })).toBeNull();
  });

  it("nothing while no criterion compares the file or its name", async () => {
    renderPage("/duplicates");
    await box("b.mkv");
    remove("Exact size");
    remove("Visual (pHash)");
    expect(ticked(await box("a.mkv"))).toBe(false);
    expect(ticked(await box("b.mkv"))).toBe(false);
  });

  it("keeps your untick through a criterion change until Suggested", async () => {
    renderPage("/duplicates");
    fireEvent.click(await box("b.mkv"));
    remove("Duration");
    expect(ticked(await box("b.mkv"))).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Suggested" }));
    expect(ticked(await box("b.mkv"))).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "None" }));
    expect(ticked(await box("b.mkv"))).toBe(false);
  });

  it("forgets your choices in another scope", async () => {
    renderPage("/duplicates");
    fireEvent.click(await box("b.mkv"));
    fireEvent.click(screen.getByRole("radio", { name: "Recurse" }));
    await waitFor(async () => expect(ticked(await box("b.mkv"))).toBe(true));
  });

  it("opens a picture on click and ticks nothing", async () => {
    renderPage("/duplicates");
    await box("b.mkv");
    fireEvent.click(screen.getAllByRole("button", { name: "Play video" })[1]!);
    expect(await screen.findByText("Playing b.mkv")).toBeTruthy();
    expect(ticked(await box("b.mkv"))).toBe(true);
  });

  it("never ticks a file a job holds", async () => {
    calls.busy = new Set([2]);
    renderPage("/duplicates");
    await box("a.mkv");
    expect(screen.queryByRole("checkbox", { name: "Select b.mkv" })).toBeNull();
    expect(screen.getByText("Queued")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("1 group");
    expect(screen.getByRole("button", { name: "Delete" }).hasAttribute("disabled")).toBe(true);
  });

  /** The job ends; a live change is what redraws the page here. */
  const release = () => {
    calls.busy = new Set();
    act(() => calls.live.onChange());
  };

  it("keeps a held file unticked when None was pressed while it was held", async () => {
    calls.rows = [...calls.rows, row(3, "c.mkv")];
    calls.busy = new Set([3]);
    renderPage("/duplicates");
    await box("b.mkv");
    fireEvent.click(screen.getByRole("button", { name: "None" }));
    release();
    expect(ticked(await box("c.mkv"))).toBe(false);
    expect(screen.getByRole("button", { name: "Delete" }).hasAttribute("disabled")).toBe(true);
  });

  it("keeps a held file unticked after the others are deleted", async () => {
    calls.rows = [...calls.rows, row(3, "c.mkv")];
    calls.busy = new Set([3]);
    renderPage("/duplicates");
    await box("b.mkv");
    fireEvent.click(screen.getByRole("button", { name: "Delete 1" }));
    fireEvent.click(await screen.findByRole("button", { name: "Move" }));
    await waitFor(() =>
      expect(screen.queryByRole("checkbox", { name: "Select b.mkv" })).toBeNull(),
    );
    release();
    expect(ticked(await box("c.mkv"))).toBe(false);
  });

  it("loads the criteria saved under the same key", async () => {
    localStorage.setItem("parallax-dup-criteria-v2", '{"use_size":false,"use_phash":false}');
    renderPage("/duplicates");
    expect(ticked(await box("b.mkv"))).toBe(false);
    expect(screen.queryByRole("button", { name: "Remove Exact size" })).toBeNull();
  });
});

describe("the criteria", () => {
  it("are added from a searchable list, grouped by what they need", async () => {
    localStorage.setItem("parallax-browse-scope:video", "all");
    renderPage("/duplicates");
    await box("b.mkv");
    fireEvent.click(screen.getByRole("button", { name: "Add criterion" }));
    expect(screen.getByText("Ready now")).toBeTruthy();
    expect(screen.getByText("Needs Extract first")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Bitrate/ }));
    expect(screen.getByText("Tolerance")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Remove Bitrate" })).toBeTruthy();
  });
});

describe("while the groups are worked out again", () => {
  beforeEach(() => localStorage.setItem("parallax-browse-scope:video", "all"));
  const canDelete = () => !screen.getByRole("button", { name: /^Delete/ }).hasAttribute("disabled");

  it("does not tick the old groups for the new criteria, and cannot delete", async () => {
    const none = { ...defaultCriteria(), use_size: false, use_duration: false, use_phash: false };
    localStorage.setItem("parallax-dup-criteria-v2", JSON.stringify(none));
    // Without criteria the one group is every file there is.
    calls.stillOn = none;
    renderPage("/duplicates");
    await box("b.mkv");
    fireEvent.click(screen.getByRole("button", { name: "Add criterion" }));
    fireEvent.click(await screen.findByRole("button", { name: /Exact size/ }));
    expect(localStorage.getItem("parallax-dup-criteria-v2")).toContain('"use_size":true');
    expect(screen.queryByText(/selected for deletion/)).toBeNull();
    expect(canDelete()).toBe(false);
  });

  it("keeps the ticks of the groups still shown, but waits with Delete", async () => {
    calls.stillOn = defaultCriteria();
    renderPage("/duplicates");
    expect(await screen.findByText(/selected for deletion/)).toBeTruthy();
    expect(canDelete()).toBe(false);
  });
});

describe("results may be incomplete", () => {
  beforeEach(() => localStorage.setItem("parallax-browse-scope:video", "all"));

  it("files changed", async () => {
    renderPage("/duplicates");
    await box("b.mkv");
    act(() => calls.live.onChange());
    expect(screen.getByText("Results may be incomplete — files changed.")).toBeTruthy();
  });

  it("criteria reach further than the last extract", async () => {
    calls.jobs = [{ id: 5, type: "duplicates", library_id: 10, status: "running" }];
    const done = { id: 5, type: "duplicates", library_id: 10, status: "completed" };
    const job = vi.spyOn(api, "getJob").mockResolvedValue(done as never);
    renderPage("/duplicates");
    await box("b.mkv");
    await waitFor(() => expect(job).toHaveBeenCalled(), { timeout: 4000 });
    await screen.findByRole("button", { name: "Extract" });
    remove("Duration");
    expect(
      await screen.findByText(
        "Results may be incomplete — criteria now reach further than the last extract.",
      ),
    ).toBeTruthy();
  });

  it("shared audio measured with other settings", async () => {
    localStorage.setItem("parallax-dup-criteria-v2", '{"use_audio":true,"use_phash":false}');
    calls.heavy.mockResolvedValue([
      { id: 1, shared_audio: "[[2,1]]" },
      { id: 2, shared_audio: "[[1,1]]" },
    ]);
    calls.jobs = [
      {
        id: 4,
        type: "duplicates",
        library_id: 10,
        status: "completed",
        settings: '{"audio_similarity":0.9,"audio_min_stretch":10}',
      },
    ];
    renderPage("/duplicates");
    expect(
      await screen.findByText(
        "Shared audio was measured with different Sounds alike / Shared for at least settings than the ones set now.",
      ),
    ).toBeTruthy();
  });
});
