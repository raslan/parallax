// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { act, render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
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
    imageApi: { ...actual.imageApi, listLibraries: vi.fn() },
    upscaleApi: { tiers: vi.fn(), start: vi.fn() },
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
vi.mock("@/hooks/useLiveClips", () => ({
  useLiveClips: vi.fn(() => ({ clips: {}, ready: true, settled: true })),
}));

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal("ResizeObserver", ResizeObserverStub);

import { api, imageApi, upscaleApi } from "@/lib/api";
import { ImageUpscale } from "./ImageUpscale";
import { ConfirmProvider } from "@/components/ConfirmProvider";
import { useLiveClips } from "@/hooks/useLiveClips";
import { useJobsFeed } from "@/hooks/useJobsFeed";
import { liveClipDeletedNote, liveClipNote } from "@/lib/liveClips";

const withClips = (ids: number[], shared = false, ready = true) =>
  vi.mocked(useLiveClips).mockReturnValue({
    clips: Object.fromEntries(ids.map((id) => [id, { clip_name: "x.mov", clip_size: 1, shared }])),
    ready,
    settled: true,
  });

const img = (id: number, name: string, w: number, h: number) => ({
  id,
  kind: "image" as const,
  library_id: 1,
  rel_path: name,
  name,
  codec: ".jpg",
  size: 1000 * id,
  width: w,
  height: h,
  has_thumbnail: false,
  has: [],
  missing: [],
});

/** The header, which follows the jobs for the whole app. */
function Feed() {
  useJobsFeed();
  return null;
}

/** A card's tick, which is a button. */
const tick = async (name: string) =>
  fireEvent.click(await screen.findByRole("button", { name: `Select ${name}` }));

const openOptions = () => fireEvent.click(screen.getByRole("button", { name: /^Options/ }));

function chooseOriginals(mode: "Replace" | "Overwrite") {
  openOptions();
  // The section stays open for the next visit.
  if (!screen.queryByRole("button", { name: mode })) {
    fireEvent.click(screen.getByRole("button", { name: /^Originals/ }));
  }
  fireEvent.click(screen.getByRole("button", { name: mode }));
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
}

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/image-upscale?lib=1"]}>
        <ConfirmProvider>
          <Feed />
          <ImageUpscale />
        </ConfirmProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return qc;
}

beforeEach(() => {
  localStorage.clear();
  vi.mocked(imageApi.listLibraries).mockResolvedValue([
    { id: 1, name: "Photos", path: "/lib" },
  ] as never);
  vi.mocked(api.getLibraryFolders).mockResolvedValue([
    { id: 1, name: "Photos", path: "/lib", libraries: [{ kind: "image", id: 1 }] },
  ] as never);
  vi.mocked(api.getCatalogue).mockResolvedValue([
    img(1, "a.jpg", 1000, 800),
    img(2, "b.jpg", 4000, 3000),
  ] as never);
  vi.mocked(upscaleApi.tiers).mockResolvedValue({
    gpu_available: false,
    tiers: [
      { id: "fast", label: "Fast", scale: 4, speed: "fast", hint: "", scales: [1, 2, 4] },
      { id: "sharp", label: "Sharp", scale: 4, speed: "fast", hint: "", scales: [1, 2, 4] },
      { id: "natural", label: "Natural", scale: 4, speed: "slow", hint: "", scales: [1, 2, 4] },
    ],
  });
  vi.mocked(api.getJobs).mockResolvedValue([]);
  vi.mocked(api.getJob).mockResolvedValue({
    id: 9,
    type: "image_upscale",
    status: "running",
    progress: 10,
    current_file: "a.jpg",
    error: null,
  } as never);
  vi.mocked(upscaleApi.start).mockResolvedValue({ job_id: 9, skipped: [] });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("ImageUpscale", () => {
  it("has the action off until something is selected", async () => {
    renderPage();
    await screen.findByText("a.jpg");
    const btn = screen.getByRole("button", { name: "Upscale" }) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
  });

  it("selecting an image shows 'Upscale 1' and starts the job with the chosen options", async () => {
    renderPage();
    await tick("a.jpg");
    const btn = await screen.findByRole("button", { name: /Upscale 1/ });
    expect(screen.getByText(/4000×3200/)).toBeDefined();
    fireEvent.click(btn);
    await waitFor(() =>
      expect(upscaleApi.start).toHaveBeenCalledWith({
        file_ids: [1],
        tier: "fast",
        scale: 4,
        prescale: 100,
        replace: false,
        keep_original: true,
        force_cpu: false,
      }),
    );
  });

  it("says how many selected images will be saved as JPEG", async () => {
    vi.mocked(api.getCatalogue).mockResolvedValue([
      { ...img(1, "a.HEIC", 1000, 800), codec: ".HEIC" },
      img(2, "b.jpg", 4000, 3000),
      { ...img(3, "c.avif", 500, 500), codec: ".avif" },
    ] as never);
    renderPage();
    await tick("a.HEIC");
    await tick("b.jpg");
    expect(
      await screen.findByText(
        "1 of the selected images will be saved as JPEG (transparent areas turn white)",
      ),
    ).toBeDefined();
    await tick("c.avif");
    expect(
      await screen.findByText(/^2 of the selected images will be saved as JPEG/),
    ).toBeDefined();
  });

  it("shows no JPEG notice when every selected image keeps its format", async () => {
    renderPage();
    await tick("a.jpg");
    await screen.findByRole("button", { name: /Upscale 1/ });
    expect(screen.queryByText(/will be saved as JPEG/)).toBeNull();
  });

  it("pre-scale sends the model's native scale with the chosen percentage", async () => {
    renderPage();
    await tick("a.jpg");
    openOptions();
    fireEvent.click(screen.getByRole("button", { name: /^Pre-scale/ }));
    fireEvent.click(screen.getByRole("button", { name: /^25%/ }));
    expect(screen.getAllByText(/1000×800|1000 × 800/).length).toBeGreaterThan(0);
    fireEvent.click(await screen.findByRole("button", { name: /Upscale 1/ }));
    await waitFor(() =>
      expect(upscaleApi.start).toHaveBeenCalledWith({
        file_ids: [1],
        tier: "fast",
        scale: 4,
        prescale: 25,
        replace: false,
        keep_original: true,
        force_cpu: false,
      }),
    );
  });

  it("pre-scale takes a custom percentage, not only the 25 / 50 / 75 chips", async () => {
    renderPage();
    await tick("a.jpg");
    openOptions();
    fireEvent.click(screen.getByRole("button", { name: /^Pre-scale/ }));
    fireEvent.change(screen.getByLabelText(/Pre-scale percentage/), { target: { value: "60" } });
    expect(screen.getAllByText(/2400×1920|2400 × 1920/).length).toBeGreaterThan(0);
    fireEvent.click(await screen.findByRole("button", { name: /Upscale 1/ }));
    await waitFor(() =>
      expect(upscaleApi.start).toHaveBeenCalledWith(expect.objectContaining({ prescale: 60 })),
    );
  });

  it("output-size mode never sends a pre-scale", async () => {
    renderPage();
    await tick("a.jpg");
    openOptions();
    fireEvent.click(screen.getByRole("button", { name: /^Pre-scale/ }));
    fireEvent.click(screen.getByRole("button", { name: /^Output size/ }));
    fireEvent.click(await screen.findByRole("button", { name: /Upscale 1/ }));
    await waitFor(() =>
      expect(upscaleApi.start).toHaveBeenCalledWith(expect.objectContaining({ prescale: 100 })),
    );
  });

  it("replace originals keeps the originals by default and needs no confirmation", async () => {
    renderPage();
    await tick("a.jpg");
    chooseOriginals("Replace");
    fireEvent.click(await screen.findByRole("button", { name: /Upscale 1/ }));
    await waitFor(() =>
      expect(upscaleApi.start).toHaveBeenCalledWith(
        expect.objectContaining({ replace: true, keep_original: true }),
      ),
    );
  });

  it("replacing without keeping originals asks before overwriting", async () => {
    renderPage();
    await tick("a.jpg");
    chooseOriginals("Overwrite");
    fireEvent.click(await screen.findByRole("button", { name: /Upscale 1/ }));
    expect(await screen.findByText(/permanently overwritten/i)).toBeDefined();
    expect(upscaleApi.start).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /^Replace$/ }));
    await waitFor(() =>
      expect(upscaleApi.start).toHaveBeenCalledWith(
        expect.objectContaining({ replace: true, keep_original: false }),
      ),
    );
  });

  it("the overwrite confirmation says HEIC originals are deleted and replaced by a JPEG", async () => {
    vi.mocked(api.getCatalogue).mockResolvedValue([
      { ...img(1, "a.HEIC", 1000, 800), codec: ".HEIC" },
      img(2, "b.jpg", 400, 300),
    ] as never);
    renderPage();
    await tick("a.HEIC");
    await tick("b.jpg");
    chooseOriginals("Overwrite");
    fireEvent.click(await screen.findByRole("button", { name: /Upscale 2/ }));
    expect(
      await screen.findByText(
        /1 of them \(HEIC, HEIF or AVIF\) will be deleted and replaced by a JPEG/,
      ),
    ).toBeDefined();
    expect(upscaleApi.start).not.toHaveBeenCalled();
  });

  it("plain overwrite confirmation does not mention JPEG conversion", async () => {
    renderPage();
    await tick("a.jpg");
    chooseOriginals("Overwrite");
    fireEvent.click(await screen.findByRole("button", { name: /Upscale 1/ }));
    expect(await screen.findByText(/permanently overwritten/i)).toBeDefined();
    expect(screen.queryByText(/replaced by a JPEG/)).toBeNull();
  });

  it("cancelling the overwrite confirmation starts nothing", async () => {
    renderPage();
    await tick("a.jpg");
    chooseOriginals("Overwrite");
    fireEvent.click(await screen.findByRole("button", { name: /Upscale 1/ }));
    fireEvent.click(await screen.findByRole("button", { name: /Cancel/ }));
    await waitFor(() => expect(screen.queryByText(/permanently overwritten/i)).toBeNull());
    expect(upscaleApi.start).not.toHaveBeenCalled();
  });

  describe("Live Photo clips", () => {
    afterEach(() => {
      vi.mocked(useLiveClips).mockReturnValue({ clips: {}, ready: true, settled: true });
    });

    async function pick(mode: "Replace" | "Overwrite" | null) {
      renderPage();
      await tick("a.jpg");
      if (mode) chooseOriginals(mode);
      fireEvent.click(await screen.findByRole("button", { name: /Upscale 1/ }));
    }

    it("Replace asks about the clips first; confirming starts the job", async () => {
      withClips([1]);
      await pick("Replace");
      expect(await screen.findByText(new RegExp(liveClipNote(1)))).toBeDefined();
      expect(screen.getByText(/with their photos and can be restored/)).toBeDefined();
      expect(upscaleApi.start).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", { name: /^Replace$/ }));
      await waitFor(() =>
        expect(upscaleApi.start).toHaveBeenCalledWith(
          expect.objectContaining({ replace: true, keep_original: true }),
        ),
      );
    });

    it("cancelling the Replace ask starts nothing", async () => {
      withClips([1]);
      await pick("Replace");
      fireEvent.click(await screen.findByRole("button", { name: /Cancel/ }));
      await waitFor(() =>
        expect(screen.queryByText(/with their photos and can be restored/)).toBeNull(),
      );
      expect(upscaleApi.start).not.toHaveBeenCalled();
    });

    it("Keep both never asks", async () => {
      withClips([1]);
      await pick(null);
      await waitFor(() => expect(upscaleApi.start).toHaveBeenCalled());
      expect(screen.queryByText(/Live Photo/)).toBeNull();
    });

    it("Replace does not ask for a shared clip", async () => {
      withClips([1], true);
      await pick("Replace");
      await waitFor(() => expect(upscaleApi.start).toHaveBeenCalledTimes(1));
    });

    it("Replace asks when the lookup failed, as clips may go", async () => {
      withClips([1], false, false);
      await pick("Replace");
      expect(await screen.findByText(/Could not check for Live Photos/)).toBeDefined();
      expect(upscaleApi.start).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", { name: /^Replace$/ }));
      await waitFor(() => expect(upscaleApi.start).toHaveBeenCalledTimes(1));
    });

    it("the Overwrite confirm also says the clips are deleted", async () => {
      withClips([1]);
      await pick("Overwrite");
      expect(await screen.findByText(/permanently overwritten/i)).toBeDefined();
      expect(screen.getByText(new RegExp(liveClipDeletedNote(1)))).toBeDefined();
      expect(upscaleApi.start).not.toHaveBeenCalled();
    });

    it("the Overwrite confirm warns about clips even when the lookup is not ready", async () => {
      withClips([1], false, false);
      await pick("Overwrite");
      expect(await screen.findByText(/permanently overwritten/i)).toBeDefined();
      expect(
        screen.getByText(/Any Live Photo clips beside these are deleted with them/),
      ).toBeDefined();
    });
  });

  it("switching to a model with a different native scale starts from that scale", async () => {
    renderPage();
    await tick("a.jpg");
    openOptions();
    fireEvent.click(screen.getByRole("button", { name: /^Natural/ }));
    fireEvent.click(await screen.findByRole("button", { name: /Upscale 1/ }));
    await waitFor(() =>
      expect(upscaleApi.start).toHaveBeenCalledWith({
        file_ids: [1],
        tier: "natural",
        scale: 4,
        prescale: 100,
        replace: false,
        keep_original: true,
        force_cpu: false,
      }),
    );
  });

  it("lists skipped files with their reason", async () => {
    vi.mocked(upscaleApi.start).mockResolvedValue({
      job_id: 9,
      skipped: [{ id: 2, reason: "format not supported" }],
    });
    renderPage();
    await tick("a.jpg");
    fireEvent.click(await screen.findByRole("button", { name: /Upscale 1/ }));
    expect(await screen.findByText(/format not supported/)).toBeDefined();
    expect(screen.getByText(/1 image was skipped/)).toBeDefined();
  });

  it("blocks the run when the output would be over 150 MP", async () => {
    vi.mocked(api.getCatalogue).mockResolvedValue([img(1, "huge.jpg", 15000, 11000)] as never);
    renderPage();
    await tick("huge.jpg");
    const btn = (await screen.findByRole("button", { name: /Upscale 1/ })) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    expect(screen.getByText(/Too large/)).toBeDefined();
  });
  it("offers quick picks by the short side", async () => {
    renderPage();
    await screen.findByText("a.jpg");
    const smart = async (name: RegExp) => {
      fireEvent.click(screen.getByRole("button", { name: "Smart select" }));
      fireEvent.click(await screen.findByRole("button", { name }));
    };
    fireEvent.click(screen.getByRole("button", { name: "Select" }));
    fireEvent.click(screen.getByRole("button", { name: "Smart select" }));
    expect(screen.queryByRole("button", { name: /smaller than 720p/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /smaller than 1080p/ }));
    expect(await screen.findByRole("button", { name: "Upscale 1" })).toBeDefined();
    await smart(/^Select all shown\s*2 files/);
    expect(await screen.findByRole("button", { name: "Upscale 2" })).toBeDefined();
  });

  it("waits for the Live Photo lookup before it can start", async () => {
    vi.mocked(useLiveClips).mockReturnValue({ clips: {}, ready: false, settled: false });
    renderPage();
    await tick("a.jpg");
    const btn = (await screen.findByRole("button", { name: /Upscale 1/ })) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    vi.mocked(useLiveClips).mockReturnValue({ clips: {}, ready: true, settled: true });
  });

  it("only counts and sends the selected images that are still visible", async () => {
    renderPage();
    await tick("a.jpg");
    await screen.findByRole("button", { name: /Upscale 1/ });
    // jsdom is phone width, where the name box lives in the sheet.
    fireEvent.click(screen.getByRole("button", { name: /View & Filter/ }));
    fireEvent.change(screen.getByPlaceholderText("Filter by name…"), { target: { value: "zzz" } });
    await waitFor(() => expect(screen.queryByRole("button", { name: /^Upscale \d/ })).toBeNull());
  });

  it("starts from the Options button with the model and size said", async () => {
    renderPage();
    await screen.findByText("a.jpg");
    expect(await screen.findByRole("button", { name: "Options Fast · 4×" })).toBeDefined();
    openOptions();
    fireEvent.click(screen.getByRole("button", { name: /^Pre-scale/ }));
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(await screen.findByRole("button", { name: "Options Fast · 50% then 4×" })).toBeDefined();
  });

  it("sends Use CPU only, says what the GPU does and links the credits", async () => {
    renderPage();
    await tick("a.jpg");
    openOptions();
    expect(screen.getByText("CPU only — no compatible GPU found")).toBeDefined();
    fireEvent.click(screen.getByRole("switch", { name: "Use CPU only" }));
    expect(screen.getByText("Using the CPU only")).toBeDefined();
    expect(screen.getByRole("link", { name: /Phhofm/ }).getAttribute("href")).toBe(
      "/settings?tab=credits",
    );
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: "Upscale 1" }));
    await waitFor(() =>
      expect(upscaleApi.start).toHaveBeenCalledWith(expect.objectContaining({ force_cpu: true })),
    );
  });

  it("clamps a typed percentage on blur and keeps sizes a model cannot make off", async () => {
    vi.mocked(upscaleApi.tiers).mockResolvedValue({
      gpu_available: true,
      tiers: [{ id: "fast", label: "Fast", scale: 2, speed: "slow", hint: "", scales: [1, 2] }],
    });
    renderPage();
    await tick("a.jpg");
    openOptions();
    expect((screen.getByRole("button", { name: /^4×/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("needs a 4× model")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: /^Pre-scale/ }));
    const box = screen.getByLabelText("Pre-scale percentage") as HTMLInputElement;
    fireEvent.change(box, { target: { value: "5" } });
    expect(box.value).toBe("5");
    fireEvent.blur(box);
    expect(box.value).toBe("10");
    expect(screen.getByText("Largest selected image becomes", { exact: false })).toBeDefined();
    expect(screen.getByText(/0\.2× the original/)).toBeDefined();
  });

  const job = (status: string) =>
    ({
      id: 9,
      type: "image_upscale",
      status,
      progress: 10,
      total_files: 1,
      processed_files: 0,
      error: null,
      settings: '{"keep_original": true}',
    }) as never;

  it("waits while an upscale runs, says so, and says what it did on the file", async () => {
    const file = {
      id: 2,
      path: "/lib/b.jpg",
      state: "queued",
      size: 2000,
      codec: ".jpg",
      result_path: null,
      result_size: null,
      error: null,
    };
    vi.mocked(api.getJobs).mockResolvedValue([job("running")]);
    vi.mocked(api.getJobFiles).mockResolvedValue({ kind: "image", files: [file] } as never);
    const qc = renderPage();
    expect(await screen.findByText("Queued")).toBeDefined();
    await tick("a.jpg");
    const btn = screen.getByRole("button", { name: "Upscale 1" }) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    expect(screen.getByText("An upscale is already running")).toBeDefined();

    vi.mocked(api.getJobs).mockResolvedValue([job("completed")]);
    vi.mocked(api.getJobFiles).mockResolvedValue({
      kind: "image",
      files: [{ ...file, state: "done", result_path: "/lib/b_4x.jpg", result_size: 9000 }],
    } as never);
    await act(() => qc.invalidateQueries({ queryKey: ["jobs"] }));
    expect(await screen.findByText("Upscaled, 8.8 KB")).toBeDefined();
    expect(btn.disabled).toBe(false);
  });
});
