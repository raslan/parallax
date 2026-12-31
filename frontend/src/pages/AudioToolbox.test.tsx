// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";

const start = vi.hoisted(() => vi.fn());

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  const row = (id: number, name: string, duration?: number) => ({
    id,
    kind: "audio",
    library_id: 10,
    rel_path: name,
    name,
    size: 100,
    duration,
    has_thumbnail: false,
    has: [],
    missing: [],
  });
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
        Promise.resolve([row(1, "long.mp3", 1451), row(2, "short.mp3", 20), row(3, "odd.mp3")]),
      getJobs: () => Promise.resolve([]),
    },
    audioLibrariesApi: {
      ...actual.audioLibrariesApi,
      listLibraries: () =>
        Promise.resolve([{ id: 10, name: "Talks", path: "/media/talks", file_count: 3 }]),
    },
    audioToolboxApi: { start: (body: unknown) => start(body) as unknown },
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
import { AudioToolbox } from "./AudioToolbox";

beforeEach(() => {
  localStorage.clear();
  start.mockReset();
  start.mockResolvedValue({ job_id: 5 });
});
afterEach(cleanup);

async function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/audio-toolbox"]}>
        <ConfirmProvider>
          <AudioToolbox />
        </ConfirmProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await screen.findByText("long.mp3");
}

const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const addFix = (label: string) => {
  click("Add fix");
  click(new RegExp(`^${label}`));
};
const type = (label: RegExp, value: string) =>
  fireEvent.change(screen.getByRole("spinbutton", { name: label }), { target: { value } });
const sent = async () => {
  await waitFor(() => expect(start).toHaveBeenCalled());
  return start.mock.calls[0]![0] as Record<string, unknown>;
};

describe("Audio Toolbox", () => {
  it("opens a file on click and selects it only while selecting", async () => {
    await renderPage();
    expect(screen.queryByText(/selected/)).toBeNull();
    click("Select");
    fireEvent.click(screen.getByText("long.mp3"));
    expect(screen.getByText(/1 selected/)).toBeTruthy();
  });

  it("sends only the fixes in use", async () => {
    await renderPage();
    fireEvent.click(screen.getByRole("checkbox", { name: "Select long.mp3" }));
    addFix("Trim");
    click("Remove Trim");
    addFix("Repair audio");
    click("Fix 1 file");
    expect(await sent()).toEqual({
      file_ids: [1],
      trim_start: 0,
      trim_end: 0,
      channel_op: null,
      normalize: false,
      repair_audio: true,
      to_m4a: false,
      keep_original: true,
    });
  });

  it("starts the channel fix on Force mono and sends the other fixes", async () => {
    await renderPage();
    fireEvent.click(screen.getByRole("checkbox", { name: "Select long.mp3" }));
    addFix("Channel fix");
    expect(screen.getByRole("combobox").textContent).toContain("Force mono");
    addFix("Normalize loudness");
    addFix("Repackage to M4A");
    click("Fix 1 file");
    expect(await sent()).toMatchObject({ channel_op: "mono", normalize: true, to_m4a: true });
  });

  it("is off with no fix, saying why", async () => {
    await renderPage();
    fireEvent.click(screen.getByRole("checkbox", { name: "Select long.mp3" }));
    const fix = screen.getByRole<HTMLButtonElement>("button", { name: "Fix 1 file" });
    expect(fix.disabled).toBe(true);
    expect(fix.title).toBe("Pick at least one fix");
  });

  it("explains every fix, and what each leaves unchanged", async () => {
    await renderPage();
    for (const label of [
      "Trim",
      "Channel fix",
      "Normalize loudness",
      "Repair audio",
      "Repackage to M4A",
    ])
      addFix(label);
    const drawer = screen.getByRole("complementary");
    for (const text of [
      "Cut seconds off the start and/or end.",
      "Remap channels — fix one-ear audio or collapse to mono.",
      "Even out loudness to EBU R128 (two-pass). No settings.",
      /WAV, AIFF\) and MP2 cannot be repaired and are left unchanged/,
      /Other files are left unchanged\. No settings\./,
    ])
      expect(within(drawer).getByText(text)).toBeTruthy();
  });

  it("shows the trimmed length and drops the files too short for it", async () => {
    await renderPage();
    click("Select");
    click("All");
    addFix("Trim");
    type(/Start/, "30");
    expect(screen.getByText("24:11 → 23:41")).toBeTruthy();
    expect(screen.getAllByText("Shorter than the trim")).toHaveLength(1);
    click("Skip 1 too short");
    click("Fix 2 files");
    expect(((await sent()).file_ids as number[]).sort()).toEqual([1, 3]);
  });
});
