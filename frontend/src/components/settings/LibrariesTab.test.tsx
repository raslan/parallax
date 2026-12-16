// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { api } from "@/lib/api";
import type { LibraryFolder } from "@/types/libraryFolder";
import { LibrariesTab } from "./LibrariesTab";

vi.mock("@/lib/api", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/api")>();
  return {
    ...actual,
    api: {
      getLibraryFolders: vi.fn(),
      getRemovedLibraryFolders: vi.fn(),
      getLibraries: vi.fn(),
      getJobs: vi.fn(),
      getLibraryFolderLeftovers: vi.fn(),
      removeLibraryFolder: vi.fn(),
      restoreLibraryFolder: vi.fn(),
      forgetLibraryFolder: vi.fn(),
      scanLibrary: vi.fn(),
      getCatalogue: vi.fn(),
      findDuplicates: vi.fn(),
      measureEstimators: vi.fn(),
      warmThumbnails: vi.fn(),
      getJob: vi.fn(),
      deleteFolderMeasurement: vi.fn(),
      getSettings: vi.fn(),
      updateSettings: vi.fn(),
    },
    imageApi: { listLibraries: vi.fn(), scanLibrary: vi.fn() },
    audioLibrariesApi: { listLibraries: vi.fn(), scanLibrary: vi.fn() },
  };
});
vi.mock("@/hooks/useConfirm", () => ({ useConfirm: () => () => Promise.resolve(true) }));

const a = vi.mocked(api);

const folder = (over: Partial<LibraryFolder>): LibraryFolder => ({
  id: 1,
  name: "Holidays",
  path: "/media/holidays",
  libraries: [{ kind: "video", id: 4 }],
  removed_kinds: [],
  obs_media_start: null,
  obs_audio_start: null,
  ...over,
});

beforeAll(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});

beforeEach(async () => {
  const { imageApi, audioLibrariesApi } = await import("@/lib/api");
  a.getLibraryFolders.mockResolvedValue([folder({})]);
  a.getRemovedLibraryFolders.mockResolvedValue([]);
  a.getSettings.mockResolvedValue({ library_check_minutes: 60 } as never);
  a.getLibraries.mockResolvedValue([
    { id: 4, file_count: 12, last_scanned_at: "2026-12-14T10:00:00" },
  ] as never);
  a.getJobs.mockResolvedValue([]);
  a.getLibraryFolderLeftovers.mockResolvedValue([]);
  a.getCatalogue.mockResolvedValue([]);
  vi.mocked(imageApi.listLibraries).mockResolvedValue([]);
  vi.mocked(audioLibrariesApi.listLibraries).mockResolvedValue([]);
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function open() {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter>
        <LibrariesTab />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("LibrariesTab", () => {
  it("shows what each folder holds per type", async () => {
    open();
    expect(await screen.findByText("Holidays")).toBeTruthy();
    expect(await screen.findByText("12")).toBeTruthy();
  });

  it("Refresh keeps what is unchanged and Rescan reads every file again", async () => {
    a.scanLibrary.mockResolvedValue({} as never);
    open();

    fireEvent.click(await screen.findByRole("button", { name: "Refresh Holidays" }));
    await waitFor(() => expect(a.scanLibrary).toHaveBeenLastCalledWith(4, false));
    fireEvent.click(await screen.findByRole("button", { name: "Rescan Holidays" }));

    await waitFor(() => expect(a.scanLibrary).toHaveBeenLastCalledWith(4, true));
  });

  it("Remove asks first and nothing is removed until a button is pressed", async () => {
    a.removeLibraryFolder.mockResolvedValue(undefined);
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Remove Holidays" }));
    expect(a.removeLibraryFolder).not.toHaveBeenCalled();

    fireEvent.click(
      await screen.findByRole("button", { name: "Remove, keep favorites and names" }),
    );

    await waitFor(() =>
      expect(a.removeLibraryFolder).toHaveBeenCalledWith(1, { keep: true, deleteLeftovers: false }),
    );
  });

  it("offers to delete the originals kept on disk, and does so only when ticked", async () => {
    a.getLibraryFolderLeftovers.mockResolvedValue([
      { kind: "video", dir_name: "_originals/video", count: 2, total_bytes: 5_000_000 },
    ]);
    a.removeLibraryFolder.mockResolvedValue(undefined);
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Remove Holidays" }));
    fireEvent.click(await screen.findByRole("checkbox", { name: /Delete these originals/ }));

    fireEvent.click(screen.getByRole("button", { name: "Remove everything" }));

    await waitFor(() =>
      expect(a.removeLibraryFolder).toHaveBeenCalledWith(1, { keep: false, deleteLeftovers: true }),
    );
  });

  it("lists removed folders; Restore brings one back and scans it", async () => {
    const back = folder({ id: 9, name: "Old dump", libraries: [{ kind: "video", id: 7 }] });
    a.getRemovedLibraryFolders.mockResolvedValue([
      folder({ id: 9, name: "Old dump", libraries: [], removed_kinds: ["video"] }),
    ]);
    a.restoreLibraryFolder.mockResolvedValue(back);
    a.scanLibrary.mockResolvedValue({} as never);
    open();

    fireEvent.click(await screen.findByRole("button", { name: "Restore Old dump" }));

    await waitFor(() => expect(a.restoreLibraryFolder).toHaveBeenCalledWith(9));
    await waitFor(() => expect(a.scanLibrary).toHaveBeenCalledWith(7, false));
  });

  it("Delete for good forgets a removed folder after a confirm", async () => {
    a.getRemovedLibraryFolders.mockResolvedValue([
      folder({ id: 9, name: "Old dump", libraries: [], removed_kinds: ["video"] }),
    ]);
    a.forgetLibraryFolder.mockResolvedValue(undefined);
    open();

    fireEvent.click(await screen.findByRole("button", { name: "Delete Old dump for good" }));

    await waitFor(() => expect(a.forgetLibraryFolder).toHaveBeenCalledWith(9));
  });

  const row = (rel_path: string, has: boolean) => ({
    id: rel_path.length,
    kind: "video" as const,
    library_id: 4,
    rel_path,
    name: rel_path,
    has_thumbnail: false,
    has: has ? (["phash"] as const) : [],
    missing: has ? [] : (["phash"] as const),
  });

  it("the view counts what is computed and Compute runs the library job", async () => {
    a.getCatalogue.mockResolvedValue([row("1.mp4", true), row("2.mp4", false)] as never);
    a.findDuplicates.mockResolvedValue({ job_id: 3, message: "" });
    a.getJob.mockResolvedValue({ id: 3, status: "completed" } as never);
    open();
    fireEvent.click(await screen.findByRole("button", { name: "What is computed in Holidays" }));
    expect(await screen.findByText("1 / 2", {}, { timeout: 3000 })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Compute 1 missing" }));

    await waitFor(() =>
      expect(a.findDuplicates).toHaveBeenCalledWith(
        4,
        expect.objectContaining({ use_phash: true, use_size: false, use_audio: false }),
        {},
      ),
    );
  });

  it("Compression estimators are computed by their own job", async () => {
    a.getCatalogue.mockResolvedValue([
      { ...row("1.mp4", true), has: [], missing: ["estimators"] },
    ] as never);
    a.measureEstimators.mockResolvedValue({ job_id: 5, message: "" });
    a.getJob.mockResolvedValue({ id: 5, status: "completed" } as never);
    open();
    fireEvent.click(await screen.findByRole("button", { name: "What is computed in Holidays" }));
    expect(await screen.findByText("Compression estimators")).toBeTruthy();

    fireEvent.click(await screen.findByRole("button", { name: "Compute 1 missing" }));

    await waitFor(() => expect(a.measureEstimators).toHaveBeenCalledWith(4, {}));
    expect(a.findDuplicates).not.toHaveBeenCalled();
  });

  it("missing thumbnails are made by their own job", async () => {
    a.getCatalogue.mockResolvedValue([
      { ...row("1.mp4", true), has: [], missing: ["thumbnails"] },
    ] as never);
    a.warmThumbnails.mockResolvedValue({ job_id: 6, message: "" });
    a.getJob.mockResolvedValue({ id: 6, status: "completed" } as never);
    open();
    fireEvent.click(await screen.findByRole("button", { name: "What is computed in Holidays" }));
    expect(await screen.findByText("Thumbnails")).toBeTruthy();

    fireEvent.click(await screen.findByRole("button", { name: "Compute 1 missing" }));

    await waitFor(() => expect(a.warmThumbnails).toHaveBeenCalledWith(4, {}));
    expect(a.findDuplicates).not.toHaveBeenCalled();
  });

  it("ticking folders limits Compute to them", async () => {
    a.getCatalogue.mockResolvedValue([
      row("x/1.mp4", false),
      row("x/y/2.mp4", false),
      row("z/3.mp4", false),
    ] as never);
    a.findDuplicates.mockResolvedValue({ job_id: 3, message: "" });
    a.getJob.mockResolvedValue({ id: 3, status: "completed" } as never);
    open();
    fireEvent.click(await screen.findByRole("button", { name: "What is computed in Holidays" }));
    fireEvent.click(await screen.findByRole("checkbox", { name: "x" }));
    expect(await screen.findByText("0 / 2")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Compute 2 missing" }));

    await waitFor(() =>
      expect(a.findDuplicates).toHaveBeenCalledWith(4, expect.anything(), {
        folder: "x",
        recurse: true,
      }),
    );
  });

  it("a search opens the folders on the way to a match", async () => {
    a.getCatalogue.mockResolvedValue([row("x/deep/1.mp4", false), row("z/2.mp4", false)] as never);
    open();
    fireEvent.click(await screen.findByRole("button", { name: "What is computed in Holidays" }));
    await screen.findByRole("checkbox", { name: "x" });
    expect(screen.queryByRole("checkbox", { name: "x/deep" })).toBeNull();

    fireEvent.change(screen.getByRole("searchbox", { name: "Find a folder" }), {
      target: { value: "deep" },
    });

    expect(await screen.findByRole("checkbox", { name: "x/deep" })).toBeTruthy();
    expect(screen.queryByRole("checkbox", { name: "z" })).toBeNull();
  });

  it("Delete forgets a measurement after a confirm", async () => {
    a.getCatalogue.mockResolvedValue([row("1.mp4", true)] as never);
    a.deleteFolderMeasurement.mockResolvedValue(undefined);
    open();
    fireEvent.click(await screen.findByRole("button", { name: "What is computed in Holidays" }));
    await screen.findByText("1 / 1");

    fireEvent.click(screen.getByRole("button", { name: "Delete 1" }));

    await waitFor(() =>
      expect(a.deleteFolderMeasurement).toHaveBeenCalledWith(1, "video", "phash", {}),
    );
  });
});
