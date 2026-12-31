// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import type { CatalogueRow } from "@/types/catalogue";

const calls = vi.hoisted(() => ({
  catalogue: vi.fn(),
  heavy: vi.fn(),
  preflight: vi.fn(),
  merge: vi.fn(),
  jobs: [] as unknown[],
  libraries: 1,
  dragEnd: undefined as ((e: unknown) => void) | undefined,
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    observatoryApi: { data: () => Promise.resolve({ favorites: [], aliases: [], covers: [] }) },
    api: {
      ...actual.api,
      getLibraryFolders: () =>
        Promise.resolve(
          [
            {
              id: 1,
              name: "Movies",
              path: "/media/movies",
              libraries: [{ kind: "video", id: 10 }],
            },
            { id: 2, name: "Shows", path: "/media/shows", libraries: [{ kind: "video", id: 20 }] },
          ].slice(0, calls.libraries),
        ),
      getLibraries: () =>
        Promise.resolve([
          { id: 10, name: "Movies", path: "/media/movies", file_count: 3 },
          { id: 20, name: "Shows", path: "/media/shows", file_count: 1 },
        ]),
      getCatalogue: (...a: unknown[]) => calls.catalogue(...a) as unknown,
      getCatalogueHeavy: (...a: unknown[]) => calls.heavy(...a) as unknown,
      getJobs: () => Promise.resolve(calls.jobs),
      getJobFiles: () => Promise.resolve({ kind: "video", files: [] }),
    },
    compressApi: { codecs: () => Promise.resolve([]) },
    spliceApi: {
      preflight: (body: unknown) => calls.preflight(body) as unknown,
      merge: (body: unknown) => calls.merge(body) as unknown,
    },
  };
});
vi.mock("@/hooks/useMediaQuery", () => ({ useMediaQuery: (q: string) => q.includes("min-width") }));
vi.mock("@dnd-kit/core", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@dnd-kit/core")>();
  return {
    ...actual,
    DndContext: (props: React.ComponentProps<typeof actual.DndContext>) => {
      calls.dragEnd = props.onDragEnd as (e: unknown) => void;
      return <actual.DndContext {...props} />;
    },
  };
});
vi.mock("@/components/VideoThumbnail", () => ({ VideoThumbnail: () => <div /> }));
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
Element.prototype.scrollTo = () => {};
Element.prototype.scrollIntoView = () => {};

import { ConfirmProvider } from "@/components/ConfirmProvider";
import { useJobsFeed } from "@/hooks/useJobsFeed";
import { resetJobFiles } from "@/lib/jobFilesStore";
import { patchSection, reloadPlace } from "@/lib/place";
import { Splice } from "./Splice";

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

/** The header, which follows the jobs for the whole app. */
function Feed() {
  useJobsFeed();
  return null;
}

let client: QueryClient;
function renderPage(url = "/splice") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client = qc;
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[url]}>
        <ConfirmProvider>
          <Feed />
          <Splice />
        </ConfirmProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const preflight = (over: Record<string, unknown> = {}) => ({
  verdict: "copy",
  reference_file_id: 1,
  output_ext: ".mp4",
  output_dir: "/media/movies",
  library_root: "/media/movies",
  name_conflict: false,
  free_bytes: 10 ** 12,
  total_duration: 120,
  total_size: 2000,
  files: [],
  ...over,
});

const rows = [row(1, "alpha.mp4"), row(2, "bravo.mp4"), row(3, "sub/charlie.mp4")];

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  reloadPlace();
  resetJobFiles();
  calls.jobs = [];
  calls.libraries = 1;
  calls.catalogue.mockReset().mockResolvedValue(rows);
  calls.heavy.mockReset().mockResolvedValue([]);
  calls.preflight.mockReset().mockResolvedValue(preflight());
  calls.merge.mockReset().mockResolvedValue({ job_id: 5 });
});
afterEach(cleanup);

const pick = async (name: string) =>
  fireEvent.click(await screen.findByRole("button", { name: `Select ${name}` }));
const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>("button", { name });
const pickTwo = async () => {
  await pick("bravo.mp4");
  await pick("alpha.mp4");
};
/** The names in the order list, top to bottom. */
const order = () =>
  screen.getAllByRole("button", { name: "Remove from merge" }).map((b) => {
    const rowEl = b.closest("[data-merge-row]");
    return rowEl?.querySelector("p")?.textContent;
  });
const arrange = async () => {
  await pickTwo();
  fireEvent.click(button("Next: Arrange"));
  await screen.findByRole("button", { name: "Reverse" });
};
const toOptions = async () => {
  await arrange();
  fireEvent.click(button("Next: Options"));
  await screen.findByLabelText("Output name");
};
const mergeButton = () => button("Merge 2 files");
const ready = () => waitFor(() => expect(mergeButton().disabled).toBe(false), { timeout: 3000 });

describe("Splice on the browse shell", () => {
  it("opens the single library straight in, with no library picker of its own", async () => {
    renderPage();
    expect(await screen.findByText("alpha.mp4")).toBeTruthy();
    expect(screen.queryByRole("combobox", { name: "Library" })).toBeNull();
    expect(screen.queryByText("charlie.mp4")).toBeNull();
    expect(screen.getByRole("link", { name: /sub/ })).toBeTruthy();
  });

  it("shows no tab list while Merge is the only tab", async () => {
    renderPage();
    await screen.findByText("alpha.mp4");
    expect(screen.queryByRole("tablist")).toBeNull();
    expect(screen.getByRole("tabpanel")).toBeTruthy();
  });
});

describe("Splice, picking", () => {
  it("is always selecting, with All and None and no Select button", async () => {
    renderPage();
    await screen.findByText("alpha.mp4");
    expect(screen.queryByRole("button", { name: "Select" })).toBeNull();
    fireEvent.click(button("All"));
    expect(screen.getByText(/2 selected/)).toBeTruthy();
    fireEvent.click(button("None"));
    expect(screen.getByText(/0 selected/)).toBeTruthy();
  });

  it("keeps Next off under two files and says why", async () => {
    renderPage();
    await pick("alpha.mp4");
    expect(button("Next: Arrange").disabled).toBe(true);
    expect(button("Next: Arrange").title).toBe("Select at least two files");
    expect(button("2. Arrange").disabled).toBe(true);
    await pick("bravo.mp4");
    expect(button("Next: Arrange").disabled).toBe(false);
    expect(button("2. Arrange").disabled).toBe(false);
  });

  it("shows each file's place in the merge in its tick", async () => {
    renderPage();
    await pickTwo();
    expect(button("Select bravo.mp4, number 1").textContent).toBe("1");
    expect(button("Select alpha.mp4, number 2").textContent).toBe("2");
  });

  const scope = (name: string) => fireEvent.click(screen.getByRole("radio", { name }));

  it("spans folders through Recurse, keeping the order as files are added", async () => {
    renderPage();
    await pickTwo();
    scope("Recurse");
    await pick("charlie.mp4");
    expect(button("Select charlie.mp4, number 3")).toBeTruthy();
    fireEvent.click(button("Next: Arrange"));
    await screen.findByRole("button", { name: "Reverse" });
    expect(order()).toEqual(["bravo.mp4", "alpha.mp4", "charlie.mp4"]);
  });

  it("unpicks what another folder no longer shows", async () => {
    renderPage();
    await pickTwo();
    fireEvent.click(screen.getByRole("link", { name: /sub/ }));
    await screen.findByText("charlie.mp4");
    await waitFor(() => expect(screen.getByText(/0 selected/)).toBeTruthy());
  });

  it("unpicks what a narrower scope no longer shows", async () => {
    renderPage();
    await pickTwo();
    scope("Recurse");
    await pick("charlie.mp4");
    scope("Folder");
    await waitFor(() => expect(screen.getByText(/2 selected/)).toBeTruthy());
  });

  it("unpicks everything on going to the list of libraries", async () => {
    calls.libraries = 2;
    renderPage("/splice?lib=1");
    await pickTwo();
    fireEvent.click(screen.getByRole("link", { name: "Libraries" }));
    fireEvent.click(await screen.findByRole("link", { name: /Movies/ }));
    expect(await screen.findByText(/0 selected/)).toBeTruthy();
  });

  it("unpicks a file the name box hides", async () => {
    renderPage();
    await pickTwo();
    fireEvent.change(screen.getByPlaceholderText("Filter by name…"), {
      target: { value: "alpha" },
    });
    await waitFor(() => expect(screen.getByText(/1 selected/)).toBeTruthy());
  });
});

describe("Splice, filters and the draft", () => {
  const nameBox = () => screen.getByPlaceholderText("Filter by name…");

  it("takes nothing out on coming back with a different filter, or on clearing it", async () => {
    renderPage();
    await pickTwo();
    cleanup();
    patchSection("video", { search: "alpha" });
    renderPage();
    expect(await screen.findByText(/2 selected/)).toBeTruthy();
    fireEvent.change(nameBox(), { target: { value: "" } });
    await screen.findByText("bravo.mp4");
    expect(screen.getByText(/2 selected/)).toBeTruthy();
  });

  it("takes nothing out on coming back to another folder", async () => {
    renderPage();
    await pickTwo();
    cleanup();
    renderPage("/splice?path=sub");
    await screen.findByText("charlie.mp4");
    expect(screen.getByText(/2 selected/)).toBeTruthy();
    fireEvent.click(button("Next: Arrange"));
    await screen.findByRole("button", { name: "Reverse" });
    expect(order()).toEqual(["bravo.mp4", "alpha.mp4"]);
  });

  it("unpicks what a filter changed here hides", async () => {
    renderPage();
    await pickTwo();
    cleanup();
    patchSection("video", { search: "a" });
    renderPage();
    await screen.findByText(/2 selected/);
    fireEvent.change(nameBox(), { target: { value: "alp" } });
    expect(await screen.findByText(/1 selected/)).toBeTruthy();
  });
});

describe("Splice, other ways of picking", () => {
  it("inverts the picks", async () => {
    renderPage();
    await pick("alpha.mp4");
    fireEvent.click(button("Invert"));
    expect(button("Select bravo.mp4, number 1")).toBeTruthy();
    expect(button("Select alpha.mp4").getAttribute("aria-pressed")).toBe("false");
  });

  it("smart selects by conditions only, among the files shown", async () => {
    calls.catalogue.mockResolvedValue([
      { ...rows[0]!, duration: 5 },
      { ...rows[1]!, duration: 500 },
      { ...rows[2]!, duration: 5 },
    ]);
    renderPage();
    await screen.findByText("alpha.mp4");
    fireEvent.click(button("Smart select"));
    expect(screen.queryByRole("group", { name: "Quick selections" })).toBeNull();
    fireEvent.click(button("Add filter"));
    fireEvent.click(screen.getByRole("option", { name: "Duration" }));
    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "60" } });
    fireEvent.click(button("Select 1"));
    expect(await screen.findByText(/1 selected/)).toBeTruthy();
    expect(button("Select alpha.mp4, number 1")).toBeTruthy();
  });
});

describe("Splice, arranging", () => {
  it("moves a file with the arrows, and by drag to the same order", async () => {
    renderPage();
    await arrange();
    expect(order()).toEqual(["bravo.mp4", "alpha.mp4"]);
    expect(screen.getAllByRole<HTMLButtonElement>("button", { name: "Move up" })[0]!.disabled).toBe(
      true,
    );
    fireEvent.click(screen.getAllByRole("button", { name: "Move down" })[0]!);
    expect(order()).toEqual(["alpha.mp4", "bravo.mp4"]);
    act(() => calls.dragEnd?.({ active: { id: 1 }, over: { id: 2 } }));
    expect(order()).toEqual(["bravo.mp4", "alpha.mp4"]);
  });

  it("goes back to Pick when removing leaves one file, unpicking the removed one", async () => {
    renderPage();
    await arrange();
    fireEvent.click(screen.getAllByRole("button", { name: "Remove from merge" })[0]!);
    expect(await screen.findByText(/1 selected/)).toBeTruthy();
    expect(button("Next: Arrange").disabled).toBe(true);
  });

  it("goes back a step with Back", async () => {
    renderPage();
    await arrange();
    fireEvent.click(button("Back"));
    expect(await screen.findByText(/2 selected/)).toBeTruthy();
  });
});

describe("Splice, the draft", () => {
  it("survives leaving the page", async () => {
    renderPage();
    await arrange();
    cleanup();
    renderPage();
    await screen.findByRole("button", { name: "Reverse" });
    expect(order()).toEqual(["bravo.mp4", "alpha.mp4"]);
  });

  it("drops a file that is gone, and falls back to Pick under two", async () => {
    renderPage();
    await pickTwo();
    fireEvent.click(button("Next: Arrange"));
    cleanup();
    calls.catalogue.mockResolvedValue([row(2, "bravo.mp4")]);
    renderPage();
    expect(await screen.findByText(/1 selected/)).toBeTruthy();
    expect(button("Next: Arrange").disabled).toBe(true);
  });

  it("starts over for another library", async () => {
    calls.libraries = 2;
    renderPage("/splice?lib=1");
    await arrange();
    cleanup();
    calls.catalogue.mockResolvedValue([{ ...row(9, "delta.mp4"), library_id: 20 }]);
    renderPage("/splice?lib=2");
    await screen.findByText("delta.mp4");
    expect(screen.getByText(/0 selected/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Reverse" })).toBeNull();
  });
});

describe("Splice, merging", () => {
  it("sends the merge and clears what was picked", async () => {
    renderPage();
    await toOptions();
    await ready();
    fireEvent.click(mergeButton());
    await waitFor(() => expect(calls.merge).toHaveBeenCalled());
    expect(calls.merge.mock.calls[0]![0]).toMatchObject({
      file_ids: [2, 1],
      output_name: "bravo (merged)",
      output_dir: null,
      chapters: true,
      subtitles: false,
      reencode: null,
    });
    expect(await screen.findByText(/0 selected/)).toBeTruthy();
  });

  it("sends the re-encode defaults", async () => {
    calls.preflight.mockResolvedValue(preflight({ verdict: "reencode" }));
    renderPage();
    await toOptions();
    await ready();
    fireEvent.click(mergeButton());
    await waitFor(() => expect(calls.merge).toHaveBeenCalled());
    expect(calls.merge.mock.calls[0]![0]).toMatchObject({
      reencode: {
        codec: "h264",
        crf: 23,
        speed: "medium",
        reference_file_id: 1,
        force_cpu: false,
      },
    });
  });

  it("keeps Merge off on a name already taken and on an empty name", async () => {
    renderPage();
    await toOptions();
    await ready();
    fireEvent.change(screen.getByLabelText("Output name"), { target: { value: "" } });
    expect(mergeButton().disabled).toBe(true);
    calls.preflight.mockResolvedValue(preflight({ name_conflict: true }));
    fireEvent.change(screen.getByLabelText("Output name"), { target: { value: "taken" } });
    expect(await screen.findByText(/already exists/, {}, { timeout: 3000 })).toBeTruthy();
    expect(mergeButton().disabled).toBe(true);
  });

  it("shows why the check failed, on both later steps, and keeps Merge off", async () => {
    calls.preflight.mockRejectedValue(new Error("Could not read alpha.mp4"));
    renderPage();
    await arrange();
    expect(await screen.findByText("Can't merge these files")).toBeTruthy();
    fireEvent.click(button("Next: Options"));
    expect(screen.getByText("Can't merge these files")).toBeTruthy();
    expect(mergeButton().disabled).toBe(true);
  });

  it("shows a start that failed", async () => {
    calls.merge.mockRejectedValue(new Error("Output is in use"));
    renderPage();
    await toOptions();
    await ready();
    fireEvent.click(mergeButton());
    expect((await screen.findByRole("alert")).textContent).toContain("Output is in use");
  });

  it("holds only the merge itself while another runs, and says why", async () => {
    calls.jobs = [{ id: 3, type: "splice_merge", status: "running", progress: 1 }];
    renderPage();
    await toOptions();
    await waitFor(() => expect(mergeButton().title).toBe("A merge is already running"));
    expect(mergeButton().disabled).toBe(true);
    expect(button("1. Pick").disabled).toBe(false);
  });

  it("says the files are safe beside Retry with CPU", async () => {
    calls.jobs = [{ id: 3, type: "splice_merge", status: "running", progress: 1 }];
    renderPage();
    await screen.findByText("alpha.mp4");
    calls.jobs = [
      { id: 3, type: "splice_merge", status: "failed", error: "GPU encode failed: no device" },
    ];
    await client.invalidateQueries();
    expect(
      await screen.findByText("The GPU encoder failed. Your files are untouched."),
    ).toBeTruthy();
    expect(button("Retry with CPU")).toBeTruthy();
  });
});
