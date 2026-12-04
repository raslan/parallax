// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    api: { ...actual.api, getJobs: vi.fn(), getJob: vi.fn(), cancelJob: vi.fn() },
    imageApi: {
      ...actual.imageApi,
      listLibraries: vi.fn(),
      listImages: vi.fn(),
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

const img = (id: number, name: string, extension: string, size: number, w = 4000, h = 3000) => ({
  id,
  library_id: 1,
  path: `/lib/${name}`,
  filename: name,
  extension,
  size,
  width: w,
  height: h,
  scanned_at: null,
});

const MB = 1024 * 1024;

function mockImages(items: ReturnType<typeof img>[]) {
  vi.mocked(imageApi.listImages).mockResolvedValue({
    items,
    total: items.length,
    page: 1,
    page_size: 10000,
  } as never);
}

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return { qc, ...renderUi(qc) };
}

function renderUi(qc: QueryClient) {
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <TooltipProvider>
          <ConfirmProvider>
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
  vi.mocked(imageApi.listLibraries).mockResolvedValue([
    { id: 1, name: "Photos", path: "/lib" },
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

/** Clicks Compress once the Live Photo lookup for the selection has answered. */
const clickCompress = async () => {
  const btn = (await screen.findByRole("button", { name: /^Compress$/ })) as HTMLButtonElement;
  await waitFor(() => expect(btn.disabled).toBe(false));
  fireEvent.click(btn);
};

const openSettings = () =>
  fireEvent.click(screen.getByRole("button", { name: /Compression settings/ }));

describe("ImageCompress", () => {
  it("starts the job with the chosen options and asks for no confirmation", async () => {
    renderPage();
    fireEvent.click(await screen.findByText("a.jpg"));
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
    expect(await screen.findByText("Compressing: a.jpg")).toBeDefined();
  });

  it("has Keep originals on by default and disables Compress with nothing selected", async () => {
    renderPage();
    await screen.findByText("a.jpg");
    expect(
      screen.getByRole("switch", { name: "Keep originals" }).getAttribute("aria-checked"),
    ).toBe("true");
    // No dock yet, so no Compress button until something is selected.
    expect(screen.queryByRole("button", { name: /^Compress$/ })).toBeNull();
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
    fireEvent.click(await screen.findByText("a.HEIC"));
    fireEvent.click(screen.getByText("c.avif"));
    expect(await screen.findByText(/2 of the selected images will be saved as JPEG/)).toBeDefined();
    openSettings();
    fireEvent.click(screen.getByRole("button", { name: /^WebP/ }));
    expect(screen.getByText("2 of the selected images will be saved as WebP")).toBeDefined();
  });

  it("offers the smart selections for the format, the cap and big files", async () => {
    renderPage();
    await screen.findByText("a.jpg");
    const group = screen.getByRole("group", { name: "Quick selections" });
    expect(within(group).getByRole("button", { name: /over 5 MB/ })).toBeDefined();
    expect(within(group).queryByRole("button", { name: /^not/ })).toBeNull();
    openSettings();
    fireEvent.click(screen.getByRole("button", { name: "JPEG" }));
    fireEvent.click(screen.getByRole("button", { name: "1080p" }));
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
    fireEvent.click(await screen.findByText("a.jpg"));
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
    fireEvent.click(screen.getByText("a.jpg"));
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
    fireEvent.click(screen.getByText("a.jpg"));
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
    fireEvent.click(await screen.findByText("a.jpg"));
    await screen.findAllByText("-50%");
    await waitFor(() => expect(screen.queryByTestId("estimate-spinner")).toBeNull());
    const listCalls = vi.mocked(imageApi.listImages).mock.calls.length;
    // A changed size (same ids) defeats structural sharing, so the files list is a new array.
    mockImages([img(1, "a.jpg", ".jpg", 3 * MB + 1), img(2, "b.png", ".png", 6 * MB)]);
    await qc.invalidateQueries({ queryKey: qk.images() });
    expect(vi.mocked(imageApi.listImages).mock.calls.length).toBeGreaterThan(listCalls);
    await new Promise((r) => setTimeout(r, 100)); // let the new files list render, inside the debounce
    expect(screen.queryByTestId("estimate-spinner")).toBeNull();
    // Hold past the debounce: the same key means no new request and still no spinner.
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
    fireEvent.click(await screen.findByText("a.jpg"));
    await waitFor(() => expect(pendingByLength.has(1)).toBe(true));
    fireEvent.click(screen.getByText("b.png")); // selection becomes [1, 2] while [1] is in flight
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

  // The line is the one the figures will take, so a phone says what it is waiting for.
  it("leads the lone spinner as it leads the figures, until they arrive", async () => {
    vi.mocked(imageCompressApi.estimate).mockImplementation((() => new Promise(() => {})) as never);
    renderPage();
    fireEvent.click(await screen.findByText("a.jpg"));
    const spinner = await screen.findByTestId("estimate-spinner");
    expect(spinner.parentElement?.textContent).toBe("after:");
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
    fireEvent.click(await screen.findByText("a.jpg"));
    await screen.findAllByText("-50%");
    fireEvent.click(screen.getByText("b.heic"));
    openSettings();
    expect(screen.getByText("Estimating…", { selector: "p" })).toBeDefined();
    expect(screen.queryByText(/Estimated from/)).toBeNull();
    expect(screen.queryByText(/Not estimated/)).toBeNull();
  });

  it("estimates and starts on the visible selection only when the search hides a selected image", async () => {
    renderPage();
    fireEvent.click(await screen.findByText("a.jpg"));
    fireEvent.click(screen.getByText("b.png"));
    fireEvent.change(screen.getByPlaceholderText("Search images…"), { target: { value: "b.png" } });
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
    // The desktop bar holds the prompt itself.
    const phoneMedia = window.matchMedia;
    beforeEach(() => {
      vi.stubGlobal("matchMedia", () => ({
        matches: true,
        addEventListener() {},
        removeEventListener() {},
      }));
      vi.mocked(imageApi.liveClips).mockResolvedValue({
        clips: { 1: { clip_name: "a.mov", clip_size: 10, shared: false } },
      });
    });
    afterEach(() => {
      vi.stubGlobal("matchMedia", phoneMedia);
    });

    it("shows the prompt only when a selected image is a Live Photo", async () => {
      renderPage();
      fireEvent.click(await screen.findByText("b.png"));
      await screen.findByRole("region", { name: "Selection actions" });
      expect(screen.queryByRole("group", { name: "Live Photos" })).toBeNull();
      fireEvent.click(screen.getByText("a.jpg"));
      expect(await screen.findByRole("group", { name: "Live Photos" })).toBeDefined();
    });

    it("disables keep clip with Strip on and falls back to skip", async () => {
      renderPage();
      fireEvent.click(await screen.findByText("a.jpg"));
      await screen.findByRole("group", { name: "Live Photos" });
      openSettings();
      fireEvent.click(screen.getByRole("switch", { name: "Strip metadata" }));
      const keep = (await screen.findByRole("button", {
        name: /Keep the clip/,
      })) as HTMLButtonElement;
      expect(keep.disabled).toBe(true);
      expect(screen.getByText(/Switched to Skip Live Photos/)).toBeDefined();
      fireEvent.click(screen.getByRole("button", { name: /^Compress$/ }));
      await waitFor(() =>
        expect(imageCompressApi.start).toHaveBeenCalledWith(
          expect.objectContaining({ live_photos: "skip", strip_metadata: true }),
        ),
      );
    });

    it("disables keep clip for a WebP or PNG result", async () => {
      renderPage();
      fireEvent.click(await screen.findByText("a.jpg"));
      await screen.findByRole("group", { name: "Live Photos" });
      openSettings();
      fireEvent.click(screen.getByRole("button", { name: /^WebP/ }));
      const keep = (await screen.findByRole("button", {
        name: /Keep the clip/,
      })) as HTMLButtonElement;
      expect(keep.disabled).toBe(true);
      expect(screen.getByText(/needs a JPEG result/)).toBeDefined();
    });

    it("gives both reasons in one sentence when Strip is on and the result is WebP", async () => {
      renderPage();
      fireEvent.click(await screen.findByText("a.jpg"));
      await screen.findByRole("group", { name: "Live Photos" });
      openSettings();
      fireEvent.click(screen.getByRole("switch", { name: "Strip metadata" }));
      fireEvent.click(screen.getByRole("button", { name: /^WebP/ }));
      const keep = await screen.findByRole("button", { name: /Keep the clip/ });
      const note = document.getElementById(keep.getAttribute("aria-describedby") ?? "");
      expect(note?.textContent).toMatch(/Strip metadata is on, and it needs a JPEG result/);
    });

    it("asks exactly one confirmation to remove the motion without keeping originals", async () => {
      renderPage();
      fireEvent.click(await screen.findByText("a.jpg"));
      await screen.findByRole("group", { name: "Live Photos" });
      fireEvent.click(screen.getByRole("switch", { name: "Keep originals" }));
      fireEvent.click(screen.getByRole("button", { name: /Remove the motion/ }));
      fireEvent.click(screen.getByRole("button", { name: /^Compress$/ }));
      const dialog = await screen.findByRole("alertdialog");
      expect(
        within(dialog).getByText(/The motion clip of 1 Live Photo will be permanently deleted/),
      ).toBeDefined();
      expect(screen.getAllByRole("alertdialog")).toHaveLength(1);
      expect(imageCompressApi.start).not.toHaveBeenCalled();
      fireEvent.click(within(dialog).getByRole("button", { name: /Delete and compress/ }));
      await waitFor(() =>
        expect(imageCompressApi.start).toHaveBeenCalledWith(
          expect.objectContaining({ live_photos: "remove_motion", keep_original: false }),
        ),
      );
    });

    it("disables Compress while the Live Photo lookup is pending", async () => {
      vi.mocked(imageApi.liveClips).mockReturnValue(new Promise(() => {}));
      renderPage();
      fireEvent.click(await screen.findByText("a.jpg"));
      const btn = (await screen.findByRole("button", { name: /^Compress$/ })) as HTMLButtonElement;
      expect(btn.disabled).toBe(true);
      expect(btn.title).toBe("Checking for Live Photos…");
      fireEvent.click(btn);
      expect(imageCompressApi.start).not.toHaveBeenCalled();
    });

    it("enables Compress once every chunk of a 500+ selection has settled", async () => {
      // Ids 1..520 fall in two id ranges of 500: 1-499 and 500-520.
      mockImages(Array.from({ length: 520 }, (_, i) => img(i + 1, `p${i + 1}.jpg`, ".jpg", 1000)));
      let release!: () => void;
      vi.mocked(imageApi.liveClips).mockImplementation(((ids: number[]) =>
        ids.includes(520)
          ? new Promise((r) => {
              release = () => r({ clips: {} });
            })
          : Promise.resolve({ clips: {} })) as never);
      renderPage();
      await screen.findByText("p1.jpg");
      fireEvent.click(screen.getByRole("button", { name: "All" }));
      const btn = (await screen.findByRole("button", { name: /^Compress$/ })) as HTMLButtonElement;
      await waitFor(() => expect(imageApi.liveClips).toHaveBeenCalledTimes(2));
      await new Promise((r) => setTimeout(r, 20));
      expect(btn.disabled).toBe(true); // one chunk answered, one still loading
      release();
      await waitFor(() => expect(btn.disabled).toBe(false));
    }, 20000); // renders 520 cards, slow when the whole suite runs in parallel

    it("keeps the count-free confirm for remove-motion when the lookup failed", async () => {
      const { qc } = renderPage();
      fireEvent.click(await screen.findByText("a.jpg"));
      await screen.findByRole("group", { name: "Live Photos" });
      fireEvent.click(screen.getByRole("switch", { name: "Keep originals" }));
      fireEvent.click(screen.getByRole("button", { name: /Remove the motion/ }));
      vi.mocked(imageApi.liveClips).mockRejectedValue(new Error("boom"));
      fireEvent.click(screen.getByText("b.png"));
      // Really settled-and-failed, not still pending.
      await waitFor(() =>
        expect(qc.getQueryState(qk.imageLiveClips([1, 2]))?.status).toBe("error"),
      );
      const btn = (await screen.findByRole("button", { name: /^Compress$/ })) as HTMLButtonElement;
      await waitFor(() => expect(btn.disabled).toBe(false));
      fireEvent.click(btn);
      const dialog = await screen.findByRole("alertdialog");
      expect(
        within(dialog).getByText("Any Live Photo clips beside these will be permanently deleted."),
      ).toBeDefined();
      fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
      await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
      expect(imageCompressApi.start).not.toHaveBeenCalled();
      fireEvent.click(btn);
      fireEvent.click(
        within(await screen.findByRole("alertdialog")).getByRole("button", {
          name: /Delete and compress/,
        }),
      );
      await waitFor(() =>
        expect(imageCompressApi.start).toHaveBeenCalledWith(
          expect.objectContaining({ keep_original: false, live_photos: "remove_motion" }),
        ),
      );
    });

    it("keeps the Skip fallback after Strip goes off again, and says it switched", async () => {
      renderPage();
      fireEvent.click(await screen.findByText("a.jpg"));
      await screen.findByRole("group", { name: "Live Photos" });
      openSettings();
      const strip = screen.getByRole("switch", { name: "Strip metadata" });
      fireEvent.click(strip);
      await screen.findByText(/Switched to Skip Live Photos/);
      fireEvent.click(strip);
      const keep = (await screen.findByRole("button", {
        name: /Keep the clip/,
      })) as HTMLButtonElement;
      expect(keep.disabled).toBe(false);
      expect(keep.getAttribute("aria-pressed")).toBe("false");
      expect(
        screen.getByRole("button", { name: /Skip Live Photos/ }).getAttribute("aria-pressed"),
      ).toBe("true");
      expect(screen.getByText(/Switched to Skip Live Photos/)).toBeDefined();
      fireEvent.click(screen.getByRole("button", { name: /^Compress$/ }));
      await waitFor(() =>
        expect(imageCompressApi.start).toHaveBeenCalledWith(
          expect.objectContaining({ live_photos: "skip", strip_metadata: false }),
        ),
      );
    });

    it("sends the default choice, and no confirm, when no selected image is a Live Photo", async () => {
      renderPage();
      fireEvent.click(await screen.findByText("a.jpg"));
      await screen.findByRole("group", { name: "Live Photos" });
      fireEvent.click(screen.getByRole("switch", { name: "Keep originals" }));
      fireEvent.click(screen.getByRole("button", { name: /Remove the motion/ }));
      fireEvent.click(screen.getByText("a.jpg"));
      fireEvent.click(screen.getByText("b.png"));
      const btn = (await screen.findByRole("button", { name: /^Compress$/ })) as HTMLButtonElement;
      await waitFor(() => expect(btn.disabled).toBe(false));
      expect(screen.queryByRole("group", { name: "Live Photos" })).toBeNull();
      fireEvent.click(btn);
      await waitFor(() =>
        expect(imageCompressApi.start).toHaveBeenCalledWith(
          expect.objectContaining({
            file_ids: [2],
            live_photos: "keep_clip",
            keep_original: false,
          }),
        ),
      );
      expect(screen.queryByRole("alertdialog")).toBeNull();
    });

    it("does not confirm removing the motion while originals are kept", async () => {
      renderPage();
      fireEvent.click(await screen.findByText("a.jpg"));
      await screen.findByRole("group", { name: "Live Photos" });
      fireEvent.click(screen.getByRole("button", { name: /Remove the motion/ }));
      fireEvent.click(screen.getByRole("button", { name: /^Compress$/ }));
      await waitFor(() => expect(imageCompressApi.start).toHaveBeenCalledTimes(1));
      expect(screen.queryByRole("alertdialog")).toBeNull();
    });
  });

  describe("Live Photos on a phone", () => {
    beforeEach(() => {
      vi.mocked(imageApi.liveClips).mockResolvedValue({
        clips: { 1: { clip_name: "a.mov", clip_size: 10, shared: false } },
      });
    });

    const trigger = () => screen.findByRole("button", { name: /1 Live Photo.*Choose/ });

    it("shows the current choice in the bar and keeps the prompt in a sheet", async () => {
      renderPage();
      fireEvent.click(await screen.findByText("a.jpg"));
      const open = await trigger();
      expect(open.textContent).toContain("Keep the clip");
      expect(screen.queryByRole("group", { name: "Live Photos" })).toBeNull();

      fireEvent.click(open);
      const sheet = await screen.findByRole("dialog", { name: "Live Photos" });
      expect(within(sheet).getByRole("group", { name: "Live Photos" })).toBeDefined();
      fireEvent.click(within(sheet).getByRole("button", { name: /Skip Live Photos/ }));
      fireEvent.click(within(sheet).getByRole("button", { name: "Close" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect((await trigger()).textContent).toContain("Skip Live Photos");

      await clickCompress();
      await waitFor(() =>
        expect(imageCompressApi.start).toHaveBeenCalledWith(
          expect.objectContaining({ live_photos: "skip" }),
        ),
      );
    });

    it("says in the bar that it switched the choice itself", async () => {
      renderPage();
      fireEvent.click(await screen.findByText("a.jpg"));
      await trigger();
      openSettings();
      fireEvent.click(screen.getByRole("switch", { name: "Strip metadata" }));
      fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect((await trigger()).textContent).toContain("Switched to Skip Live Photos");
    });
  });

  it("lists the images the server skipped, with a reason each", async () => {
    vi.mocked(imageCompressApi.start).mockResolvedValue({
      job_id: 9,
      skipped: [{ id: 2, reason: "animated images are not compressed" }],
    });
    renderPage();
    fireEvent.click(await screen.findByText("b.png"));
    await clickCompress();
    expect(await screen.findByText("1 image was skipped")).toBeDefined();
    expect(screen.getByText(/animated images are not compressed/)).toBeDefined();
  });

  it("resumes an active image compress job on mount", async () => {
    vi.mocked(api.getJobs).mockResolvedValue([
      { id: 9, type: "image_compress", status: "running", progress: 10 },
    ] as never);
    renderPage();
    expect(await screen.findByText("Compressing: a.jpg")).toBeDefined();
  });

  it("keeps no persisted state for its settings", async () => {
    renderPage();
    await screen.findByText("a.jpg");
    const before = JSON.stringify({ ...localStorage });
    openSettings();
    fireEvent.click(screen.getByRole("button", { name: "JPEG" }));
    fireEvent.click(screen.getByRole("switch", { name: "Strip metadata" }));
    fireEvent.click(screen.getByRole("switch", { name: "Keep originals" }));
    expect(JSON.stringify({ ...localStorage })).toBe(before);
    expect(JSON.stringify({ ...sessionStorage })).toBe("{}");
  });
});
