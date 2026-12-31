// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { act, render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    observatoryApi: { data: () => Promise.resolve({ favorites: [], aliases: [], covers: [] }) },
    api: {
      ...actual.api,
      getJobs: vi.fn(),
      getJob: vi.fn(),
      cancelJob: vi.fn(),
      getLibraryFolders: vi.fn(),
      getCatalogue: vi.fn(),
      getJobFiles: vi.fn(),
    },
    imageApi: {
      ...actual.imageApi,
      listLibraries: vi.fn(),
      liveClips: vi.fn(),
    },
    compressApi: { ...actual.compressApi, resolutions: vi.fn() },
    imageCompressApi: { estimate: vi.fn(), start: vi.fn() },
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
vi.mock("@/components/ImageThumbnail", () => ({ ImageThumbnail: () => <div /> }));

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal("ResizeObserver", ResizeObserverStub);

import { api, compressApi, imageApi, imageCompressApi, qk } from "@/lib/api";
import { ImageCompress } from "./ImageCompress";
import { ConfirmProvider } from "@/components/ConfirmProvider";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useJobsFeed } from "@/hooks/useJobsFeed";

const img = (id: number, name: string, extension: string, size: number, w = 4000, h = 3000) => ({
  id,
  kind: "image" as const,
  library_id: 1,
  rel_path: name,
  name,
  codec: extension,
  size,
  width: w,
  height: h,
  has_thumbnail: false,
  has: [],
  missing: [],
});

const MB = 1024 * 1024;

function mockImages(items: ReturnType<typeof img>[]) {
  vi.mocked(api.getCatalogue).mockResolvedValue(items as never);
}

/** The header, which follows the jobs for the whole app. */
function Feed() {
  useJobsFeed();
  return null;
}

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return { qc, ...renderUi(qc) };
}

function renderUi(qc: QueryClient) {
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/image-compress?lib=1"]}>
        <TooltipProvider>
          <ConfirmProvider>
            <Feed />
            <ImageCompress />
          </ConfirmProvider>
        </TooltipProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const jpgGroup = { sampled: 3, files: 3, size_in: 3000, size_out: 1500, estimated: true };
const heicGroup = { sampled: 3, files: 3, size_in: 1000, size_out: 1300, estimated: true };

beforeEach(() => {
  localStorage.clear();
  vi.mocked(imageApi.listLibraries).mockResolvedValue([
    { id: 1, name: "Photos", path: "/lib" },
  ] as never);
  vi.mocked(api.getLibraryFolders).mockResolvedValue([
    { id: 1, name: "Photos", path: "/lib", libraries: [{ kind: "image", id: 1 }] },
  ] as never);
  mockImages([img(1, "a.jpg", ".jpg", 3 * MB), img(2, "b.png", ".png", 6 * MB)]);
  vi.mocked(compressApi.resolutions).mockResolvedValue([
    { id: "original", label: "Original", max_short_side: null },
    { id: "1080p", label: "1080p", max_short_side: 1080 },
  ]);
  vi.mocked(imageApi.liveClips).mockResolvedValue({ clips: {} });
  vi.mocked(imageCompressApi.estimate).mockReturnValue(new Promise(() => {}));
  vi.mocked(api.getJobs).mockResolvedValue([]);
  vi.mocked(api.getJob).mockResolvedValue({
    id: 9,
    type: "image_compress",
    status: "running",
    progress: 10,
    current_file: "a.jpg",
    error: null,
  } as never);
  vi.mocked(imageCompressApi.start).mockResolvedValue({ job_id: 9, skipped: [] });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const compressButton = () =>
  screen.findByRole("button", {
    name: /^(Compress( \d+ images?)?|Add \d+ to queue)$/,
  }) as Promise<HTMLButtonElement>;

/** A card's tick, which is a button. */
const tick = async (name: string) =>
  fireEvent.click(await screen.findByRole("button", { name: `Select ${name}` }));

/** The selection is in and the Live Photo lookup has answered. */
const lookedUp = async () => {
  const btn = await compressButton();
  await waitFor(() => expect(btn.disabled).toBe(false));
  return btn;
};

const clickCompress = async () => fireEvent.click(await lookedUp());

const openSettings = () => fireEvent.click(screen.getByRole("button", { name: /^Options/ }));

describe("ImageCompress", () => {
  it("starts the job with the chosen options and asks for no confirmation", async () => {
    renderPage();
    await tick("a.jpg");
    await clickCompress();
    await waitFor(() =>
      expect(imageCompressApi.start).toHaveBeenCalledWith({
        file_ids: [1],
        format: "same",
        quality: 80,
        max_resolution: null,
        strip_metadata: false,
        keep_original: true,
        live_photos: "keep_clip",
      }),
    );
    expect(screen.queryByRole("alertdialog")).toBeNull();
    await waitFor(() => expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull());
  });

  it("has Keep originals on by default and disables Compress with nothing selected", async () => {
    renderPage();
    await screen.findByText("a.jpg");
    expect((await compressButton()).disabled).toBe(true);
    openSettings();
    expect(
      screen.getByRole("switch", { name: "Keep originals" }).getAttribute("aria-checked"),
    ).toBe("true");
  });

  it("hides Quality for PNG", async () => {
    renderPage();
    await screen.findByText("a.jpg");
    openSettings();
    expect(screen.getByTestId("quality-slider")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "PNG" }));
    expect(screen.queryByTestId("quality-slider")).toBeNull();
  });

  it("counts the images saved in another format and follows the chosen format", async () => {
    mockImages([
      img(1, "a.HEIC", ".HEIC", MB),
      img(2, "b.jpg", ".jpg", MB),
      img(3, "c.avif", ".avif", MB),
    ]);
    renderPage();
    await tick("a.HEIC");
    await tick("c.avif");
    expect(await screen.findByText(/2 of the selected images will be saved as JPEG/)).toBeDefined();
    openSettings();
    fireEvent.click(screen.getByRole("button", { name: /^WebP/ }));
    expect(screen.getByText("2 of the selected images will be saved as WebP")).toBeDefined();
  });

  it("offers the smart selections for the format, the cap and big files", async () => {
    renderPage();
    await screen.findByText("a.jpg");
    const openSmart = async () => {
      fireEvent.click(screen.getByRole("button", { name: "Smart select" }));
      return screen.findByRole("group", { name: "Quick selections" });
    };
    fireEvent.click(screen.getByRole("button", { name: "Select" }));
    let group = await openSmart();
    expect(within(group).getByRole("button", { name: /over 5 MB/ })).toBeDefined();
    expect(within(group).queryByRole("button", { name: /^not/ })).toBeNull();
    fireEvent.keyDown(group, { key: "Escape" });
    openSettings();
    fireEvent.click(screen.getByRole("button", { name: "JPEG" }));
    fireEvent.click(screen.getByRole("button", { name: /^Max resolution/ }));
    fireEvent.click(screen.getByRole("button", { name: "1080p" }));
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    group = await openSmart();
    const notJpeg = await within(group).findByRole("button", { name: /not JPEG/ });
    expect(within(group).getByRole("button", { name: /above 1080p/ })).toBeDefined();
    fireEvent.click(notJpeg);
    expect(await screen.findByText(/1 selected/)).toBeDefined();
  });

  it("shows no badge before an estimate, then per group, red when a group grows", async () => {
    mockImages([img(1, "a.jpg", ".jpg", 3000), img(2, "b.heic", ".heic", 1000)]);
    let resolve!: (v: unknown) => void;
    vi.mocked(imageCompressApi.estimate).mockReturnValue(
      new Promise((r) => {
        resolve = r;
      }) as never,
    );
    renderPage();
    await screen.findByText("a.jpg");
    expect(screen.queryAllByTestId("savings-badge")).toHaveLength(0);
    await waitFor(() => expect(imageCompressApi.estimate).toHaveBeenCalled());
    resolve({
      samples: Array.from({ length: 6 }, (_, i) => ({
        id: i,
        group: "jpg",
        size_in: 1,
        size_out: 1,
      })),
      groups: { jpg: jpgGroup, heic: heicGroup },
      budget_exhausted: false,
    });
    const good = await screen.findByText("-50%");
    expect(screen.getAllByTestId("savings-badge")).toHaveLength(2);
    expect(good.className).toContain("text-green-400");
    const grow = screen.getByText("+30%");
    expect(grow.className).toContain("text-red-400");
  });

  it("shows a flat selection estimate as a plain 0%, not a red +0%", async () => {
    vi.mocked(imageCompressApi.estimate).mockResolvedValue({
      samples: [{ id: 1, group: "jpg", size_in: 1, size_out: 1 }],
      groups: { jpg: { sampled: 3, files: 3, size_in: 3000, size_out: 3000, estimated: true } },
      budget_exhausted: false,
    });
    renderPage();
    await tick("a.jpg");
    const badge = await screen.findByText("0%");
    expect(screen.queryByText("+0%")).toBeNull();
    expect(badge.className).not.toContain("text-red-400");
    expect(badge.className).not.toContain("text-green-400");
  });

  it("estimates the library sample when nothing is selected and the selection when something is", async () => {
    renderPage();
    await screen.findByText("a.jpg");
    await waitFor(() =>
      expect(imageCompressApi.estimate).toHaveBeenCalledWith(
        {
          file_ids: [1, 2],
          format: "same",
          quality: 80,
          max_resolution: null,
          strip_metadata: false,
        },
        expect.anything(),
      ),
    );
    await tick("a.jpg");
    await waitFor(() =>
      expect(imageCompressApi.estimate).toHaveBeenLastCalledWith(
        expect.objectContaining({ file_ids: [1] }),
        expect.anything(),
      ),
    );
  });

  it("aborts the superseded estimate request when the selection changes", async () => {
    const signals: AbortSignal[] = [];
    vi.mocked(imageCompressApi.estimate).mockImplementation(((
      _body: unknown,
      signal: AbortSignal,
    ) => {
      signals.push(signal);
      return new Promise(() => {});
    }) as never);
    renderPage();
    await screen.findByText("a.jpg");
    await waitFor(() => expect(signals).toHaveLength(1));
    await tick("a.jpg");
    await waitFor(() => expect(signals).toHaveLength(2));
    expect(signals[0]!.aborted).toBe(true);
    expect(signals[1]!.aborted).toBe(false);
  });

  it("does not flash the estimating spinner when a refetch brings the same files", async () => {
    vi.mocked(imageCompressApi.estimate).mockResolvedValue({
      samples: [{ id: 1, group: "jpg", size_in: 1, size_out: 1 }],
      groups: { jpg: jpgGroup },
      budget_exhausted: false,
    });
    const { qc } = renderPage();
    await tick("a.jpg");
    await screen.findAllByText("-50%");
    await waitFor(() => expect(screen.queryByTestId("estimate-spinner")).toBeNull());
    const listCalls = vi.mocked(api.getCatalogue).mock.calls.length;
    mockImages([img(1, "a.jpg", ".jpg", 3 * MB + 1), img(2, "b.png", ".png", 6 * MB)]);
    await qc.invalidateQueries({ queryKey: ["catalogue"] });
    expect(vi.mocked(api.getCatalogue).mock.calls.length).toBeGreaterThan(listCalls);
    await new Promise((r) => setTimeout(r, 100));
    expect(screen.queryByTestId("estimate-spinner")).toBeNull();
    const estimateCalls = vi.mocked(imageCompressApi.estimate).mock.calls.length;
    await new Promise((r) => setTimeout(r, 500));
    expect(screen.queryByTestId("estimate-spinner")).toBeNull();
    expect(vi.mocked(imageCompressApi.estimate).mock.calls.length).toBe(estimateCalls);
  });

  it("never shows a superseded answer as the new selection's estimate", async () => {
    const pendingByLength = new Map<number, (v: unknown) => void>();
    vi.mocked(imageCompressApi.estimate).mockImplementation(((body: { file_ids: number[] }) =>
      body.file_ids.length === 2
        ? new Promise(() => {})
        : new Promise((r) => pendingByLength.set(body.file_ids[0]!, r))) as never);
    renderPage();
    await tick("a.jpg");
    await waitFor(() => expect(pendingByLength.has(1)).toBe(true));
    await tick("b.png");
    await waitFor(() =>
      expect(imageCompressApi.estimate).toHaveBeenLastCalledWith(
        expect.objectContaining({ file_ids: [1, 2] }),
        expect.anything(),
      ),
    );
    pendingByLength.get(1)!({
      samples: [{ id: 1, group: "jpg", size_in: 1, size_out: 1 }],
      groups: { jpg: jpgGroup },
      budget_exhausted: false,
    });
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryAllByTestId("savings-badge")).toHaveLength(0);
    expect(screen.queryByText(/→/)).toBeNull();
  });

  it("leads the lone spinner as it leads the figures, until they arrive", async () => {
    vi.mocked(imageCompressApi.estimate).mockImplementation((() => new Promise(() => {})) as never);
    renderPage();
    await tick("a.jpg");
    const spinner = await screen.findByTestId("estimate-spinner");
    expect(spinner.parentElement?.textContent).toBe("after:");
  });

  it("says where Restore puts the original, and offers the resolutions", async () => {
    renderPage();
    await screen.findByText("a.jpg");
    openSettings();
    expect(screen.getByText(/in place of the new file/)).toBeDefined();
    expect(screen.getByText(/HEIC, HEIF and AVIF are never written/)).toBeDefined();
    const strip = () => screen.getByRole("switch", { name: "Strip metadata" });
    expect(strip().getAttribute("aria-checked")).toBe("false");
    expect(screen.getByText(/EXIF and GPS.*colour profile is kept/)).toBeDefined();
  });

  it("says the files would grow and that sampling stopped at the time limit", async () => {
    mockImages([img(1, "a.jpg", ".jpg", 1000)]);
    vi.mocked(imageCompressApi.estimate).mockResolvedValue({
      samples: [{ id: 1, group: "jpg", size_in: 1, size_out: 1 }],
      groups: { jpg: { sampled: 3, files: 3, size_in: 1000, size_out: 1300, estimated: true } },
      budget_exhausted: true,
    });
    renderPage();
    await screen.findByText("a.jpg");
    openSettings();
    expect(await screen.findByText("Files would grow 30%")).toBeDefined();
    expect(
      screen.getByText(
        "Estimated from 1 sample image, real size can differ. Stopped at the time limit",
      ),
    ).toBeDefined();
  });

  it("sends every changed option, and says them on the Options button", async () => {
    renderPage();
    await tick("a.jpg");
    openSettings();
    fireEvent.click(screen.getByRole("button", { name: "JPEG" }));
    fireEvent.click(screen.getByRole("button", { name: /^Max resolution/ }));
    fireEvent.click(await screen.findByRole("button", { name: "1080p" }));
    fireEvent.click(screen.getByRole("switch", { name: "Strip metadata" }));
    fireEvent.click(screen.getByRole("switch", { name: "Keep originals" }));
    expect(screen.getByRole("status", { name: "Estimating" })).toBeDefined();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(
      await screen.findByRole("button", {
        name: "Options JPEG · quality 80 · max 1080p · metadata stripped",
      }),
    ).toBeDefined();
    await clickCompress();
    await waitFor(() =>
      expect(imageCompressApi.start).toHaveBeenCalledWith({
        file_ids: [1],
        format: "jpeg",
        quality: 80,
        max_resolution: 1080,
        strip_metadata: true,
        keep_original: false,
        live_photos: "keep_clip",
      }),
    );
  });

  it("lists groups the service could not estimate", async () => {
    mockImages([img(1, "a.jpg", ".jpg", 3000), img(2, "b.heic", ".heic", 1000)]);
    vi.mocked(imageCompressApi.estimate).mockResolvedValue({
      samples: [{ id: 1, group: "jpg", size_in: 1, size_out: 1 }],
      groups: {
        jpg: jpgGroup,
        heic: { sampled: 1, files: 4, size_in: 10, size_out: 5, estimated: false },
      },
      budget_exhausted: false,
    });
    renderPage();
    await screen.findByText("a.jpg");
    openSettings();
    expect(await screen.findByText("Not estimated: HEIC")).toBeDefined();
    expect(screen.getByText("Estimated from 1 sample image, real size can differ")).toBeDefined();
  });

  it("hides the sample count and the not-estimated line while the new selection's estimate is pending", async () => {
    mockImages([img(1, "a.jpg", ".jpg", 3000), img(2, "b.heic", ".heic", 1000)]);
    vi.mocked(imageCompressApi.estimate).mockImplementation(((body: { file_ids: number[] }) =>
      body.file_ids.length === 1
        ? Promise.resolve({
            samples: [{ id: 1, group: "jpg", size_in: 1, size_out: 1 }],
            groups: { jpg: jpgGroup },
            budget_exhausted: false,
          })
        : new Promise(() => {})) as never);
    renderPage();
    await tick("a.jpg");
    await screen.findAllByText("-50%");
    await tick("b.heic");
    openSettings();
    expect(screen.getByText("Estimating…", { selector: "p" })).toBeDefined();
    expect(screen.queryByText(/Estimated from/)).toBeNull();
    expect(screen.queryByText(/Not estimated/)).toBeNull();
  });

  it("estimates and starts on the visible selection only when the search hides a selected image", async () => {
    renderPage();
    await tick("a.jpg");
    await tick("b.png");
    // jsdom is phone width, where the name box lives in the sheet.
    fireEvent.click(screen.getByRole("button", { name: /View & Filter/ }));
    fireEvent.change(screen.getByPlaceholderText("Filter by name…"), {
      target: { value: "b.png" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() =>
      expect(imageCompressApi.estimate).toHaveBeenLastCalledWith(
        expect.objectContaining({ file_ids: [2] }),
        expect.anything(),
      ),
    );
    expect(await screen.findByText(/1 selected/)).toBeDefined();
    await clickCompress();
    await waitFor(() =>
      expect(imageCompressApi.start).toHaveBeenCalledWith(
        expect.objectContaining({ file_ids: [2] }),
      ),
    );
  });

  describe("Live Photos", () => {
    beforeEach(() => {
      vi.mocked(imageApi.liveClips).mockResolvedValue({
        clips: { 1: { clip_name: "a.mov", clip_size: 10, shared: false } },
      });
    });

    const toggleKeepOriginals = async () => {
      openSettings();
      fireEvent.click(screen.getByRole("switch", { name: "Keep originals" }));
      await closeSettings();
    };
    const closeSettings = async () => {
      fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    };
    const heading = () => screen.queryByRole("heading", { name: "Live Photos" });
    const liveDialog = async () => {
      const title = await screen.findByRole("heading", { name: "Live Photos" });
      const dialog = title.closest(".fixed") as HTMLElement;
      return { dialog, group: within(dialog).getByRole("group", { name: "Live Photos" }) };
    };

    it("keeps the choice out of the bar and asks when Compress is pressed", async () => {
      renderPage();
      await tick("a.jpg");
      expect(screen.queryByRole("group", { name: "Live Photos" })).toBeNull();
      await clickCompress();
      const { dialog } = await liveDialog();
      expect(imageCompressApi.start).not.toHaveBeenCalled();
      expect(
        within(dialog)
          .getByRole("button", { name: /Keep the clip/ })
          .getAttribute("aria-pressed"),
      ).toBe("true");
      fireEvent.click(within(dialog).getByRole("button", { name: /Skip Live Photos/ }));
      fireEvent.click(within(dialog).getByRole("button", { name: "Compress" }));
      await waitFor(() =>
        expect(imageCompressApi.start).toHaveBeenCalledWith(
          expect.objectContaining({ live_photos: "skip" }),
        ),
      );
      await waitFor(() => expect(heading()).toBeNull());
    });

    it("does not ask when no selected image is a Live Photo", async () => {
      renderPage();
      await tick("b.png");
      await clickCompress();
      await waitFor(() =>
        expect(imageCompressApi.start).toHaveBeenCalledWith(
          expect.objectContaining({ file_ids: [2], live_photos: "keep_clip" }),
        ),
      );
      expect(heading()).toBeNull();
    });

    it("cancel starts nothing", async () => {
      renderPage();
      await tick("a.jpg");
      await clickCompress();
      const { dialog } = await liveDialog();
      fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
      await waitFor(() => expect(heading()).toBeNull());
      expect(imageCompressApi.start).not.toHaveBeenCalled();
    });

    it("disables keep clip with Strip on and falls back to skip", async () => {
      renderPage();
      await tick("a.jpg");
      await lookedUp();
      openSettings();
      fireEvent.click(screen.getByRole("switch", { name: "Strip metadata" }));
      await closeSettings();
      await clickCompress();
      const { dialog } = await liveDialog();
      const keep = within(dialog).getByRole("button", {
        name: /Keep the clip/,
      }) as HTMLButtonElement;
      expect(keep.disabled).toBe(true);
      expect(within(dialog).getByText(/Switched to Skip Live Photos/)).toBeDefined();
      fireEvent.click(within(dialog).getByRole("button", { name: "Compress" }));
      await waitFor(() =>
        expect(imageCompressApi.start).toHaveBeenCalledWith(
          expect.objectContaining({ live_photos: "skip", strip_metadata: true }),
        ),
      );
    });

    it("disables keep clip for a WebP or PNG result", async () => {
      renderPage();
      await tick("a.jpg");
      await lookedUp();
      openSettings();
      fireEvent.click(screen.getByRole("button", { name: /^WebP/ }));
      await closeSettings();
      await clickCompress();
      const { dialog } = await liveDialog();
      const keep = within(dialog).getByRole("button", {
        name: /Keep the clip/,
      }) as HTMLButtonElement;
      expect(keep.disabled).toBe(true);
      expect(within(dialog).getByText(/needs a JPEG result/)).toBeDefined();
    });

    it("gives both reasons in one sentence when Strip is on and the result is WebP", async () => {
      renderPage();
      await tick("a.jpg");
      await lookedUp();
      openSettings();
      fireEvent.click(screen.getByRole("switch", { name: "Strip metadata" }));
      fireEvent.click(screen.getByRole("button", { name: /^WebP/ }));
      await closeSettings();
      await clickCompress();
      const { dialog } = await liveDialog();
      const keep = within(dialog).getByRole("button", { name: /Keep the clip/ });
      const note = document.getElementById(keep.getAttribute("aria-describedby") ?? "");
      expect(note?.textContent).toMatch(/Strip metadata is on, and it needs a JPEG result/);
    });

    describe("when the selection changes under the open dialog", () => {
      const clip = (name: string) => ({ clip_name: name, clip_size: 10, shared: false });

      /** Both images are Live Photos, picked, with the dialog set to delete their clips. */
      async function openDialog(after: (ids: number[]) => Promise<unknown>) {
        vi.mocked(imageApi.liveClips).mockImplementation(((ids: number[]) =>
          ids.length === 2
            ? Promise.resolve({ clips: { 1: clip("a.mov"), 2: clip("b.mov") } })
            : after(ids)) as never);
        const { qc } = renderPage();
        await tick("a.jpg");
        await tick("b.png");
        await toggleKeepOriginals();
        await clickCompress();
        const { dialog } = await liveDialog();
        fireEvent.click(within(dialog).getByRole("button", { name: /Remove the motion/ }));
        const leave = async (...left: ReturnType<typeof img>[]) => {
          mockImages(left);
          await act(() => qc.invalidateQueries({ queryKey: ["catalogue"] }));
        };
        return { dialog, leave };
      }
      const b = img(2, "b.png", ".png", 6 * MB);

      it("says no count and cannot be confirmed while the clips are looked up again", async () => {
        let answer!: (v: unknown) => void;
        const { dialog, leave } = await openDialog(() => new Promise((r) => (answer = r)));
        await leave(b);
        const checking = await within(dialog).findByRole("button", {
          name: "Checking for Live Photos…",
        });
        expect((checking as HTMLButtonElement).disabled).toBe(true);
        expect(within(dialog).queryByText(/\d+ Live Photos?/)).toBeNull();
        fireEvent.click(checking);
        expect(imageCompressApi.start).not.toHaveBeenCalled();
        await act(async () => answer({ clips: { 2: clip("b.mov") } }));
        expect(
          await within(dialog).findByText(/clip of 1 Live Photo will be permanently deleted/),
        ).toBeDefined();
        fireEvent.click(within(dialog).getByRole("button", { name: "Delete and compress" }));
        await waitFor(() =>
          expect(imageCompressApi.start).toHaveBeenCalledWith(
            expect.objectContaining({ file_ids: [2], live_photos: "remove_motion" }),
          ),
        );
      });

      it("closes without starting when no Live Photo is left", async () => {
        const { leave } = await openDialog(() => Promise.resolve({ clips: {} }));
        await leave(b);
        await waitFor(() => expect(heading()).toBeNull());
        expect(imageCompressApi.start).not.toHaveBeenCalled();
      });

      it("closes when the new lookup fails, and Compress then spares the clips", async () => {
        const { leave } = await openDialog(() => Promise.reject(new Error("boom")));
        await leave(b);
        await waitFor(() => expect(heading()).toBeNull());
        expect(imageCompressApi.start).not.toHaveBeenCalled();
        // The delete was never confirmed; the PNG had already made the saved choice Skip.
        await clickCompress();
        await waitFor(() =>
          expect(imageCompressApi.start).toHaveBeenCalledWith(
            expect.objectContaining({ file_ids: [2], live_photos: "skip" }),
          ),
        );
      });
    });

    it("warns in the same dialog before removing the motion without keeping originals", async () => {
      renderPage();
      await tick("a.jpg");
      await toggleKeepOriginals();
      await clickCompress();
      const { dialog } = await liveDialog();
      expect(within(dialog).queryByText(/permanently deleted/)).toBeNull();
      fireEvent.click(within(dialog).getByRole("button", { name: /Remove the motion/ }));
      expect(
        within(dialog).getByText(/The motion clip of 1 Live Photo will be permanently deleted/),
      ).toBeDefined();
      expect(heading()).not.toBeNull();
      expect(imageCompressApi.start).not.toHaveBeenCalled();
      fireEvent.click(within(dialog).getByRole("button", { name: /Delete and compress/ }));
      await waitFor(() =>
        expect(imageCompressApi.start).toHaveBeenCalledWith(
          expect.objectContaining({ live_photos: "remove_motion", keep_original: false }),
        ),
      );
    });

    it("does not warn about removing the motion while originals are kept", async () => {
      renderPage();
      await tick("a.jpg");
      await clickCompress();
      const { dialog } = await liveDialog();
      fireEvent.click(within(dialog).getByRole("button", { name: /Remove the motion/ }));
      expect(within(dialog).queryByText(/permanently deleted/)).toBeNull();
      fireEvent.click(within(dialog).getByRole("button", { name: "Compress" }));
      await waitFor(() =>
        expect(imageCompressApi.start).toHaveBeenCalledWith(
          expect.objectContaining({ live_photos: "remove_motion", keep_original: true }),
        ),
      );
    });

    it("disables Compress while the Live Photo lookup is pending", async () => {
      vi.mocked(imageApi.liveClips).mockReturnValue(new Promise(() => {}));
      renderPage();
      await tick("a.jpg");
      const btn = await compressButton();
      expect(btn.disabled).toBe(true);
      expect(btn.title).toBe("Checking for Live Photos…");
      fireEvent.click(btn);
      expect(imageCompressApi.start).not.toHaveBeenCalled();
    });

    it("enables Compress only once every chunk of the lookup has settled", async () => {
      mockImages([img(1, "p1.jpg", ".jpg", 1000), img(520, "p520.jpg", ".jpg", 1000)]);
      let release!: () => void;
      vi.mocked(imageApi.liveClips).mockImplementation(((ids: number[]) =>
        ids.includes(520)
          ? new Promise((r) => {
              release = () => r({ clips: {} });
            })
          : Promise.resolve({ clips: {} })) as never);
      renderPage();
      await screen.findByText("p1.jpg");
      await tick("p1.jpg");
      fireEvent.click(screen.getByRole("button", { name: "All" }));
      const btn = await compressButton();
      await waitFor(() => expect(imageApi.liveClips).toHaveBeenCalledTimes(2));
      await new Promise((r) => setTimeout(r, 20));
      expect(btn.disabled).toBe(true);
      release();
      await waitFor(() => expect(btn.disabled).toBe(false));
    });

    it("starts without asking when the lookup failed", async () => {
      const { qc } = renderPage();
      vi.mocked(imageApi.liveClips).mockRejectedValue(new Error("boom"));
      await tick("b.png");
      await waitFor(() => expect(qc.getQueryState(qk.imageLiveClips([2]))?.status).toBe("error"));
      await clickCompress();
      await waitFor(() =>
        expect(imageCompressApi.start).toHaveBeenCalledWith(
          expect.objectContaining({ live_photos: "keep_clip" }),
        ),
      );
      expect(heading()).toBeNull();
    });

    it.each([
      ["keeping", true],
      ["not keeping", false],
    ])("never takes clips away unasked after the lookup failed, %s originals", async (_, keep) => {
      vi.mocked(imageCompressApi.start).mockRejectedValueOnce(new Error("no job"));
      const { qc } = renderPage();
      await tick("a.jpg");
      if (!keep) await toggleKeepOriginals();
      await clickCompress();
      const { dialog } = await liveDialog();
      fireEvent.click(within(dialog).getByRole("button", { name: /Remove the motion/ }));
      fireEvent.click(within(dialog).getByRole("button", { name: /ompress$/ }));
      await waitFor(() => expect(imageCompressApi.start).toHaveBeenCalledTimes(1));
      vi.mocked(imageCompressApi.start).mockClear();
      vi.mocked(imageApi.liveClips).mockRejectedValue(new Error("boom"));
      await tick("b.png");
      await waitFor(() =>
        expect(qc.getQueryState(qk.imageLiveClips([1, 2]))?.status).toBe("error"),
      );
      await clickCompress();
      await waitFor(() =>
        expect(imageCompressApi.start).toHaveBeenCalledWith(
          expect.objectContaining({ live_photos: "skip", keep_original: keep }),
        ),
      );
    });

    it("keeps the Skip fallback after Strip goes off again, and says it switched", async () => {
      renderPage();
      await tick("a.jpg");
      await lookedUp();
      openSettings();
      const strip = screen.getByRole("switch", { name: "Strip metadata" });
      fireEvent.click(strip);
      fireEvent.click(strip);
      await closeSettings();
      await clickCompress();
      const { dialog } = await liveDialog();
      const keep = within(dialog).getByRole("button", {
        name: /Keep the clip/,
      }) as HTMLButtonElement;
      expect(keep.disabled).toBe(false);
      expect(keep.getAttribute("aria-pressed")).toBe("false");
      expect(
        within(dialog)
          .getByRole("button", { name: /Skip Live Photos/ })
          .getAttribute("aria-pressed"),
      ).toBe("true");
      expect(within(dialog).getByText(/Switched to Skip Live Photos/)).toBeDefined();
      fireEvent.click(within(dialog).getByRole("button", { name: "Compress" }));
      await waitFor(() =>
        expect(imageCompressApi.start).toHaveBeenCalledWith(
          expect.objectContaining({ live_photos: "skip", strip_metadata: false }),
        ),
      );
    });
  });

  it("lists the images the server skipped, with a reason each", async () => {
    vi.mocked(imageCompressApi.start).mockResolvedValue({
      job_id: 9,
      skipped: [{ id: 2, reason: "animated images are not compressed" }],
    });
    renderPage();
    await tick("b.png");
    await clickCompress();
    expect(await screen.findByText("1 image was skipped")).toBeDefined();
    expect(screen.getByText(/animated images are not compressed/)).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByText("1 image was skipped")).toBeNull();
  });

  const job = (status: string) =>
    ({
      id: 9,
      type: "image_compress",
      status,
      progress: 10,
      total_files: 1,
      processed_files: 0,
      error: null,
      settings: '{"keep_original": true}',
    }) as never;

  it("shows a job on its files, says why one was left, and queues another", async () => {
    const file = {
      id: 2,
      path: "/lib/b.png",
      state: "queued",
      size: 6 * MB,
      codec: ".png",
      result_path: null,
      result_size: null,
      error: null,
    };
    vi.mocked(api.getJobs).mockResolvedValue([job("running")]);
    vi.mocked(api.getJobFiles).mockResolvedValue({ kind: "image", files: [file] } as never);
    const { qc } = renderPage();
    expect(await screen.findByText("Queued")).toBeDefined();
    expect(screen.queryByRole("button", { name: "Select b.png" })).toBeNull();
    await tick("a.jpg");
    expect((await compressButton()).textContent).toBe("Add 1 to queue");

    vi.mocked(api.getJobs).mockResolvedValue([job("completed")]);
    vi.mocked(api.getJobFiles).mockResolvedValue({
      kind: "image",
      files: [{ ...file, state: "skipped", error: "animated images are not compressed" }],
    } as never);
    const reads = vi.mocked(imageApi.listLibraries).mock.calls.length;
    await act(() => qc.invalidateQueries({ queryKey: ["jobs"] }));
    expect(await screen.findByText("animated images are not compressed")).toBeDefined();
    expect(screen.getByText("Left as it was")).toBeDefined();
    await waitFor(() =>
      expect(vi.mocked(imageApi.listLibraries).mock.calls.length).toBeGreaterThan(reads),
    );
  });

  it("shows a start that was refused and keeps the selection", async () => {
    vi.mocked(imageCompressApi.start).mockRejectedValue(
      new Error('409: {"detail":"a.jpg is already in a job."}'),
    );
    renderPage();
    await tick("a.jpg");
    await clickCompress();
    expect((await screen.findByRole("alert")).textContent).toBe("a.jpg is already in a job.");
    expect((await compressButton()).textContent).toBe("Compress 1 image");
  });

  it("keeps no persisted state for its settings", async () => {
    renderPage();
    await screen.findByText("a.jpg");
    const before = JSON.stringify({ ...localStorage });
    const visit = JSON.stringify({ ...sessionStorage });
    openSettings();
    fireEvent.click(screen.getByRole("button", { name: "JPEG" }));
    fireEvent.click(screen.getByRole("switch", { name: "Strip metadata" }));
    fireEvent.click(screen.getByRole("switch", { name: "Keep originals" }));
    expect(JSON.stringify({ ...localStorage })).toBe(before);
    expect(JSON.stringify({ ...sessionStorage })).toBe(visit);
  });
});
