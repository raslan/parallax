// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import type { CatalogueRow } from "@/types/catalogue";
import type { Job } from "@/types/job";

const calls = vi.hoisted(() => ({
  catalogue: vi.fn(),
  heavy: vi.fn(),
  start: vi.fn(),
  jobs: [] as Job[],
}));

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
      getJobs: () => Promise.resolve(calls.jobs),
    },
    toolboxApi: { start: (body: unknown) => calls.start(body) as unknown },
  };
});
vi.mock("@/hooks/useMediaQuery", () => ({ useMediaQuery: (q: string) => q.includes("min-width") }));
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

import { ConfirmProvider } from "@/components/ConfirmProvider";
import { Toolbox } from "./Toolbox";

const row = (id: number, rel_path: string, duration?: number): CatalogueRow => ({
  id,
  kind: "video",
  library_id: 10,
  rel_path,
  name: rel_path.split("/").pop() ?? rel_path,
  size: 100,
  codec: "h264",
  duration,
  scanned: true,
  status: "done",
  has_thumbnail: false,
  has: [],
  missing: [],
});

function renderPage(url = "/toolbox") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[url]}>
        <ConfirmProvider>
          <Toolbox />
        </ConfirmProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const drawer = () => screen.getByRole("complementary");
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const addFix = (label: string) => {
  click("Add fix");
  click(new RegExp(`^${label}`));
};
const pick = async (name: string) =>
  fireEvent.click(await screen.findByRole("button", { name: `Select ${name}` }));
const type = (label: RegExp, value: string) =>
  fireEvent.change(screen.getByRole("spinbutton", { name: label }), { target: { value } });
const sent = async () => {
  await waitFor(() => expect(calls.start).toHaveBeenCalled());
  return calls.start.mock.calls[0]![0] as Record<string, unknown>;
};

beforeEach(() => {
  localStorage.clear();
  calls.jobs = [];
  calls.catalogue.mockReset();
  calls.heavy.mockReset();
  calls.catalogue.mockResolvedValue([row(1, "top.mp4", 1451), row(2, "sub/deep.mp4")]);
  calls.heavy.mockResolvedValue([]);
  calls.start.mockReset();
  calls.start.mockResolvedValue({ job_id: 5 });
});
afterEach(cleanup);

describe("Toolbox on the browse shell", () => {
  it("opens the single library straight in, with no library picker of its own", async () => {
    renderPage();
    expect(await screen.findByText("top.mp4")).toBeTruthy();
    expect(screen.queryByRole("combobox", { name: "Library" })).toBeNull();
    expect(screen.queryByText("deep.mp4")).toBeNull();
    expect(screen.getByRole("link", { name: /sub/ })).toBeTruthy();
  });

  it("needs no heavy values", async () => {
    renderPage();
    await screen.findByText("top.mp4");
    expect(calls.heavy).not.toHaveBeenCalled();
  });

  it("selects only what is in view", async () => {
    renderPage();
    await screen.findByText("top.mp4");
    await pick("top.mp4");
    await waitFor(() => expect(screen.getByText(/1 selected/)).toBeTruthy());
    expect(screen.getByRole("button", { name: "All" }).hasAttribute("disabled")).toBe(true);
  });

  it("opens Smart select with conditions and no shortcuts", async () => {
    renderPage();
    await screen.findByText("top.mp4");
    click("Select");
    click("Smart select");
    expect(await screen.findByText("Or select the files that match")).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Quick selections" })).toBeNull();
  });
});

describe("the fixes", () => {
  it("opens an added fix, and keeps its value when removed and added again", async () => {
    renderPage();
    await screen.findByText("top.mp4");
    addFix("Trim");
    type(/Start/, "30");
    click("Remove Trim");
    expect(screen.queryByRole("spinbutton", { name: /Start/ })).toBeNull();
    addFix("Trim");
    expect(screen.getByRole<HTMLInputElement>("spinbutton", { name: /Start/ }).value).toBe("30");
  });

  it("keeps its own order, not the order they were added", async () => {
    renderPage();
    await screen.findByText("top.mp4");
    addFix("Faststart");
    addFix("Rotate");
    addFix("Trim");
    const removes = within(drawer())
      .getAllByRole("button", { name: /^Remove / })
      .map((b) => b.getAttribute("aria-label"));
    expect(removes).toEqual(["Remove Trim", "Remove Rotate", "Remove Faststart"]);
  });

  it("says the value of a closed fix", async () => {
    renderPage();
    await screen.findByText("top.mp4");
    addFix("Rotate");
    click(/^Rotate/);
    expect(within(drawer()).getByText("90°")).toBeTruthy();
  });

  it("explains every fix", async () => {
    renderPage();
    await screen.findByText("top.mp4");
    for (const label of [
      "Trim",
      "Audio channel",
      "Rotate",
      "Normalize volume",
      "Repair audio",
      "Faststart",
      "A/V sync offset",
    ])
      addFix(label);
    for (const text of [
      /Cut seconds off the start and\/or end\. Stream-copied/,
      "Fix one-ear audio by copying one channel to both.",
      /Actually rotates pixels/,
      "Even out loudness (EBU R128, single-pass). No settings.",
      /Unreadable parts of the audio are replaced with silence\. No settings\./,
      /Move moov atom to front .* No settings\./,
      /Shift audio relative to video\. Positive delays/,
    ])
      expect(within(drawer()).getByText(text)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add fix" })).toBeNull();
  });

  it("sends only the fixes in use, and no sync of 0", async () => {
    renderPage();
    await screen.findByText("top.mp4");
    await pick("top.mp4");
    addFix("Trim");
    type(/End/, "5");
    click("Remove Trim");
    addFix("A/V sync offset");
    addFix("Repair audio");
    click("Fix 1 file");
    expect(await sent()).toEqual({
      file_ids: [1],
      trim_start: 0,
      trim_end: 0,
      audio_channel: null,
      rotate_deg: null,
      normalize: false,
      repair_audio: true,
      faststart: false,
      sync_offset_ms: null,
      keep_original: true,
    });
  });

  it("sends each fix's value, and Keep originals off", async () => {
    renderPage();
    await screen.findByText("top.mp4");
    await pick("top.mp4");
    fireEvent.click(screen.getByRole("switch", { name: "Keep originals" }));
    addFix("Trim");
    type(/Start/, "2");
    type(/End/, "-4");
    addFix("Audio channel");
    click("left");
    addFix("Rotate");
    click("180°");
    addFix("A/V sync offset");
    type(/ms/, "-20");
    addFix("Normalize volume");
    addFix("Faststart");
    click("Fix 1 file");
    expect(await sent()).toMatchObject({
      trim_start: 2,
      trim_end: 0,
      audio_channel: "left",
      rotate_deg: 180,
      sync_offset_ms: -20,
      normalize: true,
      faststart: true,
      keep_original: false,
    });
  });
});

describe("the Fix button", () => {
  it("is off with no fix, saying why, and off with nothing selected", async () => {
    renderPage();
    await screen.findByText("top.mp4");
    const fix = () => screen.getByRole<HTMLButtonElement>("button", { name: /^Fix/ });
    expect(fix().disabled).toBe(true);
    expect(fix().title).toBe("Pick at least one fix");
    await pick("top.mp4");
    expect(fix().disabled).toBe(true);
    addFix("Faststart");
    expect(fix().disabled).toBe(false);
    expect(fix().title).toBe("");
    click("None");
    expect(fix().disabled).toBe(true);
  });

  it("offers to queue while a job is going", async () => {
    calls.jobs = [{ id: 3, type: "toolbox_fix", status: "running" } as Job];
    renderPage();
    await screen.findByText("top.mp4");
    await pick("top.mp4");
    expect(await screen.findByRole("button", { name: "Add 1 to queue" })).toBeTruthy();
  });

  it("says why a job would not start", async () => {
    calls.start.mockRejectedValue(new Error("No fix selected"));
    renderPage();
    await screen.findByText("top.mp4");
    await pick("top.mp4");
    addFix("Faststart");
    click("Fix 1 file");
    expect((await screen.findByRole("alert")).textContent).toContain("No fix selected");
    expect(screen.getByText(/1 selected/)).toBeTruthy();
  });
});

describe("the trim on the files", () => {
  beforeEach(() => {
    calls.catalogue.mockResolvedValue([
      row(1, "long.mp4", 1451),
      row(2, "short.mp4", 20),
      row(3, "unknown.mp4"),
    ]);
  });

  it("shows the length before and after, and which files are too short", async () => {
    renderPage();
    await screen.findByText("long.mp4");
    expect(screen.queryByText("24:11 → 23:41")).toBeNull();
    addFix("Trim");
    type(/Start/, "30");
    expect(screen.getByText("24:11 → 23:41")).toBeTruthy();
    expect(screen.getAllByText("Shorter than the trim")).toHaveLength(1);
  });

  it("drops the picked files that are too short, and only those", async () => {
    renderPage();
    await screen.findByText("long.mp4");
    click("Select");
    click("All");
    addFix("Trim");
    type(/Start/, "30");
    click("Skip 1 too short");
    click("Fix 2 files");
    expect((await sent()).file_ids).toEqual([1, 3]);
  });

  it("offers no skip without a trim", async () => {
    renderPage();
    await screen.findByText("long.mp4");
    click("Select");
    click("All");
    addFix("Trim");
    type(/Start/, "30");
    click("Remove Trim");
    expect(screen.queryByRole("button", { name: /^Skip/ })).toBeNull();
  });
});
