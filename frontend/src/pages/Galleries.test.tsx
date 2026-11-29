// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    api: {
      ...actual.api,
      getGalleryOptions: vi.fn().mockResolvedValue({}),
      getGalleryArchive: vi
        .fn()
        .mockResolvedValue({ path: "/a.sqlite3", exists: false, size: 0, entries: 0 }),
      getGalleryUrlLists: vi.fn().mockResolvedValue({ lists: [] }),
      getGalleryUrlList: vi.fn().mockResolvedValue({ name: "default", text: "" }),
      putGalleryOptions: vi.fn().mockResolvedValue({ ok: true }),
      getGalleryListTypes: vi.fn(),
      putGalleryListTypes: vi.fn().mockResolvedValue({ override: null, effective: {} }),
      deleteGalleryListTypes: vi.fn().mockResolvedValue(undefined),
      getGalleryListDir: vi.fn().mockResolvedValue({ override: null, effective: "" }),
      putGalleryListDir: vi.fn().mockResolvedValue({ override: "/d", effective: "/d" }),
      deleteGalleryListDir: vi.fn().mockResolvedValue(undefined),
      galleryDlInfo: vi.fn().mockResolvedValue({ installed: true, version: "1.27.0", path: "/x" }),
      galleryYtdlImpersonateTargets: vi.fn().mockResolvedValue({ targets: [] }),
    },
  };
});

// The real picker browses the filesystem; the tests only need "a folder was chosen".
vi.mock("@/components/DirPicker", () => ({
  DirPicker: ({ onSelect }: { onSelect: (p: string) => void; onClose: () => void }) => (
    <button type="button" onClick={() => onSelect("/media/art")}>
      pick /media/art
    </button>
  ),
}));

// Radix Slider (in GalleryOptionsPanel) reads ResizeObserver, absent from jsdom.
class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal("ResizeObserver", ResizeObserverStub);

afterEach(cleanup);

// Radix Select scrolls the highlighted option into view; jsdom has no layout.
beforeEach(() => {
  Element.prototype.scrollIntoView = () => {};
});

import { api } from "@/lib/api";
import { Galleries } from "./Galleries";
import { ConfirmProvider } from "@/components/ConfirmProvider";

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ConfirmProvider>
        <MemoryRouter>
          <Galleries />
        </MemoryRouter>
      </ConfirmProvider>
    </QueryClientProvider>,
  );
}

describe("Galleries page", () => {
  it("renders the header and an empty queue", async () => {
    renderPage();
    expect(screen.getByText("Galleries")).toBeTruthy();
    expect(await screen.findByText("No galleries yet")).toBeTruthy();
  });

  it("shows the options panel once seeded", async () => {
    renderPage();
    expect(screen.getByText("Options")).toBeTruthy();
    // seed-once effect swaps the loader for the real panel — its first label.
    expect(await screen.findByText("Base directory")).toBeTruthy();
  });
});

describe("Galleries per-list content type", () => {
  const types = { typeVideo: true, typeAudio: false, typeImage: false, typeAny: false };

  function fileModeApi() {
    vi.mocked(api.getGalleryOptions).mockResolvedValue({
      inputMode: "file",
      urlList: "mine",
      baseDir: "/g",
    } as never);
    vi.mocked(api.getGalleryUrlLists).mockResolvedValue({ lists: [{ name: "mine", count: 1 }] });
    vi.mocked(api.getGalleryListTypes).mockResolvedValue({ override: null, effective: types });
  }

  afterEach(() => {
    vi.mocked(api.getGalleryOptions).mockResolvedValue({} as never);
    vi.mocked(api.getGalleryUrlLists).mockResolvedValue({ lists: [] });
    vi.mocked(api.putGalleryListTypes).mockClear();
    vi.mocked(api.putGalleryOptions).mockClear();
  });

  it("has no scope toggle in paste mode", async () => {
    renderPage();
    await screen.findByText("Content type");
    expect(screen.queryByText("This list")).toBeNull();
  });

  it("saves a toggle to the list endpoint, not the global options", async () => {
    fileModeApi();
    renderPage();
    // the checkbox is enabled (global scope) before the seeded file mode lands, so wait for the
    // per-list scope toggle first, then for the list's types to load
    await screen.findByRole("group", { name: "Content type scope" });
    await waitFor(() =>
      expect((screen.getByRole("checkbox", { name: "Image" }) as HTMLButtonElement).disabled).toBe(
        false,
      ),
    );
    fireEvent.click(screen.getByRole("checkbox", { name: "Image" }));
    await waitFor(() =>
      expect(api.putGalleryListTypes).toHaveBeenCalledWith("mine", { ...types, typeImage: true }),
    );
    expect(api.putGalleryOptions).not.toHaveBeenCalled();
  });

  it("All lists scope edits the global options instead", async () => {
    fileModeApi();
    renderPage();
    const group = await screen.findByRole("group", { name: "Content type scope" });
    fireEvent.click(within(group).getByText("All lists"));
    fireEvent.click(await screen.findByRole("checkbox", { name: "Image" }));
    await waitFor(() => expect(api.putGalleryOptions).toHaveBeenCalled(), { timeout: 3000 });
    const lastPut = vi.mocked(api.putGalleryOptions).mock.calls.at(-1)?.[0];
    expect(lastPut?.typeImage).toBe(true);
    expect(api.putGalleryListTypes).not.toHaveBeenCalled();
  });

  it("Use global clears an existing override", async () => {
    fileModeApi();
    vi.mocked(api.getGalleryListTypes).mockResolvedValue({
      override: { ...types, typeAudio: true },
      effective: { ...types, typeAudio: true },
    });
    renderPage();
    fireEvent.click(await screen.findByText("Use global"));
    await waitFor(() => expect(api.deleteGalleryListTypes).toHaveBeenCalledWith("mine"));
  });
});

describe("Galleries per-list base directory", () => {
  function fileModeApi() {
    vi.mocked(api.getGalleryOptions).mockResolvedValue({
      inputMode: "file",
      urlList: "mine",
      baseDir: "/g",
    } as never);
    vi.mocked(api.getGalleryUrlLists).mockResolvedValue({ lists: [{ name: "mine", count: 1 }] });
    vi.mocked(api.getGalleryListTypes).mockResolvedValue({
      override: null,
      effective: { typeVideo: true, typeAudio: false, typeImage: false, typeAny: false },
    });
    vi.mocked(api.getGalleryListDir).mockResolvedValue({ override: null, effective: "/g" });
  }

  afterEach(() => {
    vi.mocked(api.getGalleryOptions).mockResolvedValue({} as never);
    vi.mocked(api.getGalleryUrlLists).mockResolvedValue({ lists: [] });
    vi.mocked(api.getGalleryListDir).mockResolvedValue({ override: null, effective: "" });
    vi.mocked(api.getGalleryListDir).mockClear();
    vi.mocked(api.putGalleryListDir).mockClear();
    vi.mocked(api.deleteGalleryListDir).mockClear();
    vi.mocked(api.putGalleryOptions).mockClear();
  });

  it("shows the same scope toggle as content type", async () => {
    fileModeApi();
    renderPage();
    expect(await screen.findByRole("group", { name: "Base directory scope" })).toBeTruthy();
    expect(screen.queryByText(/Overrides the global setting/)).toBeNull();
  });

  it("shows the override and clears it with Use global", async () => {
    fileModeApi();
    vi.mocked(api.getGalleryListDir).mockResolvedValue({
      override: "/media/art",
      effective: "/media/art",
    });
    renderPage();
    expect(await screen.findByText(/Overrides the global setting for this list/)).toBeTruthy();
    fireEvent.click(screen.getByText("Use global"));
    await waitFor(() => expect(api.deleteGalleryListDir).toHaveBeenCalledWith("mine"));
  });

  it("saves a chosen folder to the list endpoint, not the global options", async () => {
    fileModeApi();
    renderPage();
    await screen.findByRole("group", { name: "Base directory scope" });
    // the list's dir is still loading in list scope, so Change waits for it (as the types do)
    await waitFor(() =>
      expect((screen.getByText("Change") as HTMLButtonElement).disabled).toBe(false),
    );
    fireEvent.click(screen.getByText("Change"));
    fireEvent.click(await screen.findByText("pick /media/art"));
    await waitFor(() => expect(api.putGalleryListDir).toHaveBeenCalledWith("mine", "/media/art"));
    expect(api.putGalleryOptions).not.toHaveBeenCalled();
  });

  it("All lists scope writes the directory through the global options", async () => {
    fileModeApi();
    renderPage();
    const group = await screen.findByRole("group", { name: "Base directory scope" });
    fireEvent.click(within(group).getByText("All lists"));
    fireEvent.click(screen.getByText("Change"));
    fireEvent.click(await screen.findByText("pick /media/art"));
    await waitFor(() => expect(api.putGalleryOptions).toHaveBeenCalled(), { timeout: 3000 });
    const lastPut = vi.mocked(api.putGalleryOptions).mock.calls.at(-1)?.[0];
    expect(lastPut?.baseDir).toBe("/media/art");
    expect(api.putGalleryListDir).not.toHaveBeenCalled();
  });

  it("keeps each override's scope independent", async () => {
    fileModeApi();
    renderPage();
    const dirGroup = await screen.findByRole("group", { name: "Base directory scope" });
    const typeGroup = screen.getByRole("group", { name: "Content type scope" });
    fireEvent.click(within(typeGroup).getByRole("button", { name: "All lists" }));
    expect(
      within(dirGroup).getByRole("button", { name: "This list" }).getAttribute("aria-pressed"),
    ).toBe("true");
  });

  it("closes the picker instead of writing to a newly selected list", async () => {
    fileModeApi();
    vi.mocked(api.getGalleryUrlLists).mockResolvedValue({
      lists: [
        { name: "mine", count: 1 },
        { name: "other", count: 1 },
      ],
    });
    vi.mocked(api.getGalleryListDir).mockImplementation(async (name: string) =>
      name === "other"
        ? { override: null, effective: "/other" }
        : { override: null, effective: "/g" },
    );
    renderPage();
    await screen.findByRole("group", { name: "Base directory scope" });
    await waitFor(() =>
      expect((screen.getByText("Change") as HTMLButtonElement).disabled).toBe(false),
    );
    fireEvent.click(screen.getByText("Change"));
    expect(await screen.findByText("pick /media/art")).toBeTruthy();

    fireEvent.keyDown(screen.getByRole("combobox", { name: "URL list" }), { key: "ArrowDown" });
    fireEvent.click(await screen.findByRole("option", { name: /^other/ }));

    // the panel is keyed by the selected list, so the open browse cannot follow it across
    await waitFor(() => expect(screen.queryByText("pick /media/art")).toBeNull());
    expect(api.putGalleryListDir).not.toHaveBeenCalled();
  });

  it("has no per-list directory control in paste mode", async () => {
    renderPage();
    await screen.findByText("Base directory");
    expect(screen.queryByRole("group", { name: "Base directory scope" })).toBeNull();
    expect(api.getGalleryListDir).not.toHaveBeenCalled();
  });
});
