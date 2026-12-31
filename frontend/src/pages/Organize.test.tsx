// @vitest-environment jsdom
import { StrictMode } from "react";
import { describe, it, expect, vi, afterEach, beforeEach, onTestFinished } from "vitest";
import { act, render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router";

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    api: {
      ...actual.api,
      getOrganizeRoot: vi.fn(),
      putOrganizeRoot: vi.fn(),
      startOrganizeScan: vi.fn(),
      getOrganizeScan: vi.fn(),
      getOrganizeFolder: vi.fn(),
      getOrganizeFiles: vi.fn(),
      getOrganizeDetails: vi.fn(),
      organizeDeleteFolder: vi.fn(),
      organizeMoveToSubfolder: vi.fn(),
      organizeRename: vi.fn(),
      organizeDelete: vi.fn(),
      getOrganizeTags: vi.fn(),
      planOrganizeTags: vi.fn(),
      applyOrganizeTags: vi.fn(),
    },
  };
});
vi.mock("sonner", async (importOriginal) => {
  const actual = await importOriginal<typeof import("sonner")>();
  return { ...actual, toast: { ...actual.toast, success: vi.fn(), error: vi.fn() } };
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
const media = vi.hoisted(() => ({ desktop: false }));
vi.mock("@/hooks/useMediaQuery", () => ({
  useMediaQuery: (q: string) => (q.includes("min-width") ? media.desktop : false),
}));
vi.mock("@/components/organize/OrganizeFolderPicker", () => ({
  OrganizeFolderPicker: ({ open, onSelect }: { open: boolean; onSelect: (p: string) => void }) =>
    open ? (
      <button type="button" onClick={() => onSelect("/new")}>
        pick /new
      </button>
    ) : null,
}));

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal("ResizeObserver", ResizeObserverStub);
class WorkerStub {
  onmessage = null;
  postMessage() {}
  terminate() {}
  addEventListener() {}
  removeEventListener() {}
}
vi.stubGlobal("Worker", WorkerStub);
const scrollTo = vi.fn();
Element.prototype.scrollTo = scrollTo as unknown as Element["scrollTo"];
Element.prototype.scrollIntoView = vi.fn();

import { toast } from "sonner";
import { api } from "@/lib/api";
import { Organize } from "./Organize";
import { ConfirmProvider } from "@/components/ConfirmProvider";
import { closeViewOptions, openViewOptions } from "@/test/viewOptions";
import type { OrganizeFile, OrganizeFolder, ScanState } from "@/types/organize";

const ZERO = { files: 0, images: 0, videos: 0, audio: 0, other: 0, bytes: 0 };
const SOME = { ...ZERO, files: 1, other: 1, bytes: 10 };

const TREE: Record<string, string[]> = {
  "/r": ["/r/a", "/r/사진 & #1"],
  "/r/a": ["/r/a/b"],
  "/r/a/b": [],
  "/r/사진 & #1": [],
  "/new": [],
};

function folder(path: string): OrganizeFolder {
  const root = path.startsWith("/new") ? "/new" : "/r";
  const parts = path.slice(root.length).split("/").filter(Boolean);
  const crumbs = [{ name: root.slice(1), path: root }];
  let acc = root;
  for (const p of parts) {
    acc = `${acc}/${p}`;
    crumbs.push({ name: p, path: acc });
  }
  const name = crumbs[crumbs.length - 1]!.name;
  return {
    path,
    name,
    parent: crumbs.length > 1 ? crumbs[crumbs.length - 2]!.path : null,
    breadcrumbs: crumbs,
    direct: ZERO,
    total: SOME,
    subfolders: (TREE[path] ?? []).map((p) => ({
      name: p.slice(p.lastIndexOf("/") + 1),
      path: p,
      direct: ZERO,
      total: SOME,
    })),
  };
}

let root = "/r";
beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  root = "/r";
  vi.mocked(api.getOrganizeRoot).mockImplementation(async () => ({ root }));
  vi.mocked(api.putOrganizeRoot).mockImplementation(async (p: string) => {
    root = p;
    return { root };
  });
  const done = async () => ({
    status: "done" as const,
    folders_scanned: 4,
    root,
    refreshing: false,
  });
  vi.mocked(api.startOrganizeScan).mockImplementation(done);
  vi.mocked(api.getOrganizeScan).mockImplementation(done);
  vi.mocked(api.getOrganizeFolder).mockImplementation(async (p: string) => {
    if (!(p in TREE)) throw new Error("404: Folder not found");
    return folder(p);
  });
  vi.mocked(api.getOrganizeFiles).mockResolvedValue([]);
  vi.mocked(api.organizeDeleteFolder).mockResolvedValue(undefined);
  vi.mocked(api.planOrganizeTags).mockImplementation(async (paths: string[]) => ({
    plans: Object.fromEntries(
      paths.map((p) => [
        p,
        {
          writable: true,
          how: "rewrite" as const,
          reason: null,
          fields: ["title", "description", "artist"],
          bytes_needed: 10,
          note: null,
          can_add_raw: true,
        },
      ]),
    ),
    free_bytes: { "/r/a": 1_000_000_000 },
  }));
});
afterEach(cleanup);

function Probe() {
  const loc = useLocation();
  const navigate = useNavigate();
  return (
    <>
      <output data-testid="loc">{`${loc.pathname}${loc.search}`}</output>
      <button type="button" onClick={() => void navigate(-1)}>
        browser back
      </button>
      <button type="button" onClick={() => void navigate(1)}>
        browser forward
      </button>
    </>
  );
}

function renderAt(
  entries: string[],
  wrapper?: React.JSXElementConstructor<React.PropsWithChildren>,
) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
  render(
    <QueryClientProvider client={qc}>
      <ConfirmProvider>
        <MemoryRouter initialEntries={entries} initialIndex={entries.length - 1}>
          <Routes>
            <Route path="/organize" element={<Organize />} />
            <Route path="*" element={null} />
          </Routes>
          <Probe />
        </MemoryRouter>
      </ConfirmProvider>
    </QueryClientProvider>,
    { wrapper },
  );
}

const loc = () => screen.getByTestId("loc").textContent;
const crumbs = () => screen.getByRole("navigation", { name: "Folder path" });
const current = async (name: string) =>
  waitFor(() => expect(within(crumbs()).getByText(name).getAttribute("aria-current")).toBe("page"));

describe("Organize URL navigation", () => {
  it("opens the folder named by ?path=", async () => {
    renderAt(["/organize?path=/r/a"]);
    await current("a");
    expect(api.getOrganizeFolder).toHaveBeenCalledWith("/r/a");
  });

  it("decodes encoded names (Korean, &, #, spaces)", async () => {
    renderAt([`/organize?path=${encodeURIComponent("/r/사진 & #1")}`]);
    await current("사진 & #1");
  });

  it("opening a folder pushes an entry and Back returns without a rescan", async () => {
    renderAt(["/organize"]);
    await current("r");
    const card = await screen.findByRole("link", { name: /^a/ });
    expect(card.getAttribute("href")).toBe("/organize?path=/r/a");
    fireEvent.click(card);
    await current("a");
    expect(loc()).toBe("/organize?path=/r/a");

    fireEvent.click(screen.getByRole("link", { name: /^b/ }));
    await current("b");
    expect(loc()).toBe("/organize?path=/r/a/b");

    fireEvent.click(screen.getByText("browser back"));
    await current("a");
    expect(loc()).toBe("/organize?path=/r/a");
    fireEvent.click(screen.getByText("browser back"));
    await current("r");
    expect(loc()).toBe("/organize");

    expect(api.startOrganizeScan).toHaveBeenCalledTimes(1);
    expect(api.startOrganizeScan).toHaveBeenCalledWith(false);
    expect(vi.mocked(api.getOrganizeFolder).mock.calls.filter(([p]) => p === "/r")).toHaveLength(1);
  });

  it("leaving a folder clears the selection and scrolls to the top", async () => {
    const withFile = { ...folder("/r/a"), direct: { ...ZERO, files: 1, other: 1, bytes: 10 } };
    vi.mocked(api.getOrganizeFolder).mockImplementation(async (p: string) =>
      p === "/r/a" ? withFile : folder(p),
    );
    vi.mocked(api.getOrganizeFiles).mockResolvedValue([
      { name: "x.txt", path: "/r/a/x.txt", kind: "other", size: 10, mtime: 0 },
    ]);
    renderAt(["/organize?path=/r/a"]);
    fireEvent.click(await screen.findByText("x.txt"));
    expect(await screen.findByText(/1 selected/)).toBeTruthy();

    scrollTo.mockClear();
    fireEvent.click(screen.getByRole("link", { name: /^b/ }));
    await current("b");
    expect(screen.queryByText(/1 selected/)).toBeNull();
    expect(scrollTo).toHaveBeenCalledWith({ top: 0 });

    fireEvent.click(screen.getByText("browser back"));
    await current("a");
    await screen.findByText("x.txt");
    expect(screen.queryByText(/1 selected/)).toBeNull();
  });

  it("breadcrumbs are links that push", async () => {
    renderAt(["/organize?path=/r/a/b"]);
    await current("b");
    const up = within(crumbs()).getByRole("link", { name: "a" });
    expect(up.getAttribute("href")).toBe("/organize?path=/r/a");
    expect(within(crumbs()).getByRole("link", { name: "r" }).getAttribute("href")).toBe(
      "/organize",
    );
    fireEvent.click(up);
    await current("a");
    fireEvent.click(screen.getByText("browser back"));
    await current("b");
  });

  it.each([
    ["outside the root", "/organize?path=/etc"],
    ["malformed", "/organize?path=r/../x"],
    ["deleted", "/organize?path=/r/gone"],
  ])("a path %s shows the gone state; its root link replaces the entry", async (_, url) => {
    renderAt(["/before", url]);
    const back = await screen.findByRole("link", { name: /Back to the top folder/ });
    expect(back.getAttribute("href")).toBe("/organize");
    fireEvent.click(back);
    await current("r");
    expect(loc()).toBe("/organize");
    fireEvent.click(screen.getByText("browser back"));
    await waitFor(() => expect(loc()).toBe("/before"));
  });

  it("changing the root clears the path param without a history entry", async () => {
    renderAt(["/before", "/organize?path=/r/a"]);
    await current("a");
    fireEvent.click(screen.getByRole("button", { name: /Change folder/ }));
    fireEvent.click(screen.getByText("pick /new"));
    await current("new");
    expect(loc()).toBe("/organize");
    fireEvent.click(screen.getByText("browser back"));
    await waitFor(() => expect(loc()).toBe("/before"));
  });

  it("deleting the open folder replaces it with its parent", async () => {
    renderAt(["/before", "/organize?path=/r/a/b"]);
    await current("b");
    fireEvent.click(within(crumbs()).getByRole("button", { name: "Delete b" }));
    fireEvent.click(await screen.findByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Delete folder" }));
    await waitFor(() => expect(api.organizeDeleteFolder).toHaveBeenCalledWith("/r/a/b"));
    await current("a");
    expect(loc()).toBe("/organize?path=/r/a");
    fireEvent.click(screen.getByText("browser back"));
    await waitFor(() => expect(loc()).toBe("/before"));
  });
});

describe("Organize file actions", () => {
  const FILES = [
    { name: "x.txt", path: "/r/a/x.txt", kind: "other" as const, size: 10, mtime: 0 },
    { name: "y.txt", path: "/r/a/y.txt", kind: "other" as const, size: 10, mtime: 0 },
  ];

  async function openWithFiles() {
    const withFiles = { ...folder("/r/a"), direct: { ...ZERO, files: 2, other: 2, bytes: 20 } };
    vi.mocked(api.getOrganizeFolder).mockImplementation(async (p: string) =>
      p === "/r/a" ? withFiles : folder(p),
    );
    vi.mocked(api.getOrganizeFiles).mockResolvedValue(FILES);
    renderAt(["/organize?path=/r/a"]);
    fireEvent.click(await screen.findByText("x.txt"));
    fireEvent.click(await screen.findByText("y.txt"));
    expect(await screen.findByText(/2 selected/)).toBeTruthy();
  }

  it("move to subfolder: moved files leave the selection, failed ones stay and are toasted", async () => {
    vi.mocked(api.organizeMoveToSubfolder).mockResolvedValue({
      folder: "/r/a/s",
      moved: ["/r/a/x.txt"],
      failed: [{ path: "/r/a/y.txt", error: "already exists" }],
    });
    await openWithFiles();
    fireEvent.click(screen.getByRole("button", { name: /Move to subfolder/ }));
    fireEvent.change(await screen.findByLabelText("Folder name"), { target: { value: "s" } });
    fireEvent.click(screen.getByRole("button", { name: "Move" }));
    await waitFor(() =>
      expect(api.organizeMoveToSubfolder).toHaveBeenCalledWith(
        "/r/a",
        ["/r/a/x.txt", "/r/a/y.txt"],
        "s",
      ),
    );
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Moved 1 file to s"));
    expect(toast.error).toHaveBeenCalled();
    expect(await screen.findByText(/1 selected/)).toBeTruthy();
  });

  it("a 409 from a move shows the unavailable state", async () => {
    vi.mocked(api.organizeMoveToSubfolder).mockRejectedValue(new Error("409: gone"));
    await openWithFiles();
    fireEvent.click(screen.getByRole("button", { name: /Move to subfolder/ }));
    fireEvent.change(await screen.findByLabelText("Folder name"), { target: { value: "s" } });
    fireEvent.click(screen.getByRole("button", { name: "Move" }));
    expect(await screen.findByText("This folder is no longer available")).toBeTruthy();
  });

  it("rename: renamed paths leave the selection and a toast confirms", async () => {
    vi.mocked(api.organizeRename).mockResolvedValue({
      renamed: [{ path: "/r/a/x.txt", new_path: "/r/a/z.txt" }],
      failed: [],
    });
    await openWithFiles();
    fireEvent.click(screen.getByRole("button", { name: /^Rename$/ }));
    await screen.findByText("Rename 2 files");
    fireEvent.change(screen.getByLabelText("Find"), { target: { value: "x" } });
    fireEvent.change(screen.getByLabelText("Replace with"), { target: { value: "z" } });
    fireEvent.click(screen.getAllByRole("button", { name: /^Rename/ }).at(-1)!);
    await waitFor(() =>
      expect(api.organizeRename).toHaveBeenCalledWith("/r/a", [
        { path: "/r/a/x.txt", name: "z.txt" },
      ]),
    );
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Renamed 1 file"));
    expect(await screen.findByText(/1 selected/)).toBeTruthy();
  });

  it("only the folder rename dialog says library data does not follow", async () => {
    const note =
      "Organize only renames the folder on disk. If it's part of a library, covers and scan data won't follow, and favorites are only found again if the files stay in that library. To keep everything, rename it from the library's pages instead.";
    await openWithFiles();
    fireEvent.click(screen.getByRole("button", { name: /^Rename$/ }));
    await screen.findByText("Rename 2 files");
    expect(screen.queryByText(note)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(await screen.findByRole("button", { name: "Rename b" }));
    expect(await screen.findByText(note)).toBeTruthy();
  });

  it("Rescan forces a scan and clears the selection", async () => {
    await openWithFiles();
    fireEvent.click(screen.getByRole("button", { name: /Rescan/ }));
    await waitFor(() => expect(api.startOrganizeScan).toHaveBeenCalledWith(true));
    await waitFor(() => expect(screen.queryByRole("group", { name: "Selection" })).toBeNull());
  });
});

async function listView() {
  await openViewOptions();
  fireEvent.click(screen.getByTestId("view-list"));
  closeViewOptions();
}

describe("Organize name box", () => {
  const FILES = ["Beach trip.mp4", "Notes.txt"].map((name) => ({
    name,
    path: `/r/a/${name}`,
    kind: name.endsWith("mp4") ? ("video" as const) : ("other" as const),
    size: 10,
    mtime: 0,
  }));

  beforeEach(() => {
    media.desktop = true;
    vi.mocked(api.getOrganizeFolder).mockImplementation(async (p: string) =>
      p === "/r/a" ? { ...folder(p), direct: { ...ZERO, files: 2, bytes: 20 } } : folder(p),
    );
    vi.mocked(api.getOrganizeFiles).mockResolvedValue(FILES);
    vi.mocked(api.getOrganizeDetails).mockResolvedValue({ details: {} });
  });
  afterEach(() => {
    media.desktop = false;
  });

  const box = () => screen.getByRole<HTMLInputElement>("textbox", { name: "Filter by name…" });
  const type = (value: string) => fireEvent.change(box(), { target: { value } });

  it("narrows the subfolders of a folder that holds no files", async () => {
    renderAt(["/organize"]);
    await screen.findByText("Folders · 2");
    scrollTo.mockClear();
    type("사진");
    expect(scrollTo).toHaveBeenCalledWith({ top: 0 });
    expect(screen.getByText("Folders · 1")).toBeTruthy();
    expect(screen.getByRole("link", { name: /사진/ })).toBeTruthy();
    expect(screen.queryByRole("link", { name: /^a/ })).toBeNull();

    type("zzz");
    expect(screen.getByText("No folders match")).toBeTruthy();
    expect(screen.queryByText("This folder is empty")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(screen.getByText("Folders · 2")).toBeTruthy();
  });

  it("narrows folders and files together, and says so when either has no match", async () => {
    renderAt(["/organize?path=/r/a"]);
    await screen.findByText("Notes.txt");
    type("BEACH");
    expect(screen.getByText("Beach trip.mp4")).toBeTruthy();
    expect(screen.queryByText("Notes.txt")).toBeNull();
    expect(screen.getByText("No folders match the name you typed.")).toBeTruthy();

    type("b");
    expect(screen.getByRole("link", { name: /^b/ })).toBeTruthy();
    expect(screen.getByText("Files · 1")).toBeTruthy();

    type("zzz");
    expect(screen.getByText("No files match")).toBeTruthy();
  });

  it("applies the filter conditions to files only", async () => {
    renderAt(["/organize?path=/r/a"]);
    await screen.findByText("Notes.txt");
    await openViewOptions();
    fireEvent.click(screen.getByRole("button", { name: "Add filter" }));
    fireEvent.click(screen.getByRole("option", { name: "Type" }));
    closeViewOptions();
    expect(screen.queryByText("Notes.txt")).toBeNull();
    expect(screen.getByText("Beach trip.mp4")).toBeTruthy();
    expect(screen.getByRole("link", { name: /^b/ })).toBeTruthy();
  });

  it("drops a picked file it hides, for good", async () => {
    renderAt(["/organize?path=/r/a"]);
    fireEvent.click(await screen.findByText("Beach trip.mp4"));
    fireEvent.click(screen.getByText("Notes.txt"));
    await screen.findByText(/2 selected/);
    type("notes");
    expect(await screen.findByText(/1 selected/)).toBeTruthy();
    type("");
    expect(screen.getByText("Beach trip.mp4")).toBeTruthy();
    expect(screen.getByText(/1 selected/)).toBeTruthy();
  });

  it("starts empty in the folder it found, as on the Files pages", async () => {
    renderAt(["/organize"]);
    await screen.findByText("Folders · 2");
    type("a");
    fireEvent.click(screen.getByRole("link", { name: /^a/ }));
    await current("a");
    expect(box().value).toBe("");
    expect(await screen.findByText("Files · 2")).toBeTruthy();
  });

  it("empties when names are redacted, and shows no real name when nothing matches", async () => {
    renderAt(["/organize?path=/r/a"]);
    await screen.findByText("Notes.txt");
    type("Beach trip");
    fireEvent.click(screen.getByRole("checkbox", { name: "Redact names" }));
    expect(box().value).toBe("");
    expect(screen.getAllByText("Redacted file")).toHaveLength(2);

    type("zzz");
    expect(screen.getByText("No files match")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/Beach|Notes|zzz/);
  });

  it("sits in the View & Filter sheet on a phone", async () => {
    media.desktop = false;
    renderAt(["/organize"]);
    await screen.findByText("Folders · 2");
    expect(screen.queryByRole("textbox", { name: "Filter by name…" })).toBeNull();
    await openViewOptions();
    scrollTo.mockClear();
    type("사진");
    expect(scrollTo).not.toHaveBeenCalled();
    closeViewOptions();
    expect(screen.getByText("Folders · 1")).toBeTruthy();
    expect(screen.getByRole("button", { name: "View & Filter, 1 active" })).toBeTruthy();
  });
});

describe("Organize tag columns", () => {
  const FILES = [
    { name: "x.mp3", path: "/r/a/x.mp3", kind: "audio" as const, size: 10, mtime: 0 },
    { name: "y.mp3", path: "/r/a/y.mp3", kind: "audio" as const, size: 10, mtime: 0 },
  ];

  async function open() {
    const withFiles = { ...folder("/r/a"), direct: { ...ZERO, files: 2, audio: 2, bytes: 20 } };
    vi.mocked(api.getOrganizeFolder).mockImplementation(async (p: string) =>
      p === "/r/a" ? withFiles : folder(p),
    );
    vi.mocked(api.getOrganizeFiles).mockResolvedValue(FILES);
    vi.mocked(api.getOrganizeDetails).mockResolvedValue({ details: {} });
    vi.mocked(api.getOrganizeTags).mockImplementation(async (paths: string[]) => ({
      tags: Object.fromEntries(
        paths.map((p) => [
          p,
          { fields: { description: `desc of ${p}` }, raw: {}, streams: [], truncated: false },
        ]),
      ),
    }));
    renderAt(["/organize?path=/r/a"]);
    await screen.findByText("x.mp3");
  }

  it("makes no tag request in the default grid view, however many files", async () => {
    await open();
    await new Promise((r) => setTimeout(r, 50));
    expect(api.getOrganizeTags).not.toHaveBeenCalled();
  });

  it("shows no tag column and reads no tags in the list view until columns are picked", async () => {
    await open();
    await listView();
    await screen.findByRole("button", { name: /Columns/ });
    await new Promise((r) => setTimeout(r, 50));
    expect(api.getOrganizeTags).not.toHaveBeenCalled();
  });

  it("fetches tags and shows them as columns once the list view is on and a column is chosen", async () => {
    localStorage.setItem("parallax-organize-tag-columns", '["description"]');
    await open();
    await listView();
    await waitFor(() => expect(api.getOrganizeTags).toHaveBeenCalledTimes(1));
    expect(await screen.findByText("desc of /r/a/x.mp3")).toBeTruthy();
  });
});

describe("Organize tag panel", () => {
  const FILES = [
    { name: "x.mp3", path: "/r/a/x.mp3", kind: "audio" as const, size: 10, mtime: 0 },
    { name: "y.mp3", path: "/r/a/y.mp3", kind: "audio" as const, size: 10, mtime: 0 },
  ];

  async function openAndSelect() {
    const withFiles = { ...folder("/r/a"), direct: { ...ZERO, files: 2, audio: 2, bytes: 20 } };
    vi.mocked(api.getOrganizeFolder).mockImplementation(async (p: string) =>
      p === "/r/a" ? withFiles : folder(p),
    );
    vi.mocked(api.getOrganizeFiles).mockResolvedValue(FILES);
    vi.mocked(api.getOrganizeDetails).mockResolvedValue({ details: {} });
    vi.mocked(api.getOrganizeTags).mockImplementation(async (paths: string[], full?: boolean) => ({
      tags: Object.fromEntries(
        paths.map((p) => [
          p,
          {
            fields: { description: `${full ? "FULL" : "capped"} ${p}` },
            raw: {},
            streams: [],
            truncated: false,
          },
        ]),
      ),
    }));
    renderAt(["/organize?path=/r/a"]);
    fireEvent.click(await screen.findByText("x.mp3"));
    await screen.findByText(/1 selected/);
  }

  it("shows the selected file's full tags once the Tags button is pressed", async () => {
    await openAndSelect();
    fireEvent.click(screen.getByRole("button", { name: /Tags/ }));
    expect(await screen.findByText("FULL /r/a/x.mp3")).toBeTruthy();
    const fullCalls = vi.mocked(api.getOrganizeTags).mock.calls.filter(([, full]) => full === true);
    expect(fullCalls).toEqual([[["/r/a/x.mp3"], true]]);
  });

  it("hides the panel when nothing is selected", async () => {
    await openAndSelect();
    fireEvent.click(screen.getByRole("button", { name: /Tags/ }));
    await screen.findByText("Embedded tags.");
    fireEvent.click(screen.getAllByRole("button", { name: "Clear" })[0]!);
    await waitFor(() => expect(screen.queryByText("Embedded tags.")).toBeNull());
  });
});

describe("Organize tag editing", () => {
  const FILES = [
    { name: "x.mp3", path: "/r/a/x.mp3", kind: "audio" as const, size: 10, mtime: 0 },
    { name: "y.mp3", path: "/r/a/y.mp3", kind: "audio" as const, size: 10, mtime: 0 },
  ];

  async function openAndStage() {
    const withFiles = {
      ...folder("/r/a"),
      direct: { ...ZERO, files: 2, audio: 2, bytes: 20 },
    };
    vi.mocked(api.getOrganizeFolder).mockImplementation(async (p: string) =>
      p === "/r/a" ? withFiles : folder(p),
    );
    vi.mocked(api.getOrganizeFiles).mockResolvedValue(FILES);
    vi.mocked(api.getOrganizeDetails).mockResolvedValue({ details: {} });
    vi.mocked(api.getOrganizeTags).mockImplementation(async (paths: string[]) => ({
      tags: Object.fromEntries(
        paths.map((p) => [
          p,
          { fields: { title: `Old ${p}` }, raw: {}, streams: [], truncated: false },
        ]),
      ),
    }));
    renderAt(["/organize?path=/r/a"]);
    fireEvent.click(await screen.findByText("x.mp3"));
    fireEvent.click(await screen.findByText("y.mp3"));
    await screen.findByText(/2 selected/);
    fireEvent.click(screen.getByRole("button", { name: /Tags/ }));
    const title = await screen.findByLabelText("Title");
    await waitFor(() => expect((title as HTMLInputElement).disabled).toBe(false));
    fireEvent.change(title, { target: { value: "Same title" } });
    fireEvent.blur(title);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /Tags/ }).textContent).toContain("2 edited"),
    );
  }

  const edited = (n: number) =>
    waitFor(() =>
      expect(screen.getByRole("button", { name: /Tags/ }).textContent).toContain(`${n} edited`),
    );
  const notEdited = () =>
    waitFor(() =>
      expect(screen.getByRole("button", { name: /Tags/ }).textContent).not.toContain("edited"),
    );
  async function selectBoth() {
    fireEvent.click(await screen.findByText("x.mp3"));
    fireEvent.click(await screen.findByText("y.mp3"));
    await screen.findByText(/2 selected/);
  }

  it("a staged edit shows on the Tags button, and there is no separate staged-edits button", async () => {
    await openAndStage();
    await edited(2);
    expect(screen.queryByRole("button", { name: /staged/ })).toBeNull();
  });

  it("renaming a file drops its staged edit", async () => {
    vi.mocked(api.organizeRename).mockResolvedValue({
      renamed: [{ path: "/r/a/x.mp3", new_path: "/r/a/z.mp3" }],
      failed: [],
    });
    await openAndStage();
    fireEvent.click(screen.getByRole("button", { name: /^Rename$/ }));
    await screen.findByText("Rename 2 files");
    fireEvent.change(screen.getByLabelText("Find"), { target: { value: "x" } });
    fireEvent.change(screen.getByLabelText("Replace with"), { target: { value: "z" } });
    fireEvent.click(screen.getAllByRole("button", { name: /^Rename/ }).at(-1)!);
    await edited(1);
  });

  it("deleting a file drops its staged edit", async () => {
    vi.mocked(api.organizeDelete).mockResolvedValue({
      deleted: ["/r/a/x.mp3"],
      failed: [],
      empty_folders: [],
    });
    await openAndStage();
    fireEvent.click(screen.getByRole("button", { name: /^Delete$/ }));
    fireEvent.click(await screen.findByRole("button", { name: /^Delete 2 files/ }));
    await edited(1);
  });

  it("a rescan starts over: the edits are gone", async () => {
    await openAndStage();
    fireEvent.click(screen.getByRole("button", { name: /Rescan/ }));
    await waitFor(() => expect(api.startOrganizeScan).toHaveBeenCalledWith(true));
    await waitFor(() => expect(screen.queryByRole("group", { name: "Selection" })).toBeNull());
    await selectBoth();
    await notEdited();
  });

  it("leaving the folder discards the edits for good, even coming back to it", async () => {
    await openAndStage();
    fireEvent.click(await screen.findByText("b"));
    await current("b");
    fireEvent.click(screen.getByRole("button", { name: "browser back" }));
    await current("a");
    await selectBoth();
    await notEdited();
  });
});

describe("Organize tag panel switch left on", () => {
  it("reads no tags while nothing is selected, however many files the folder has", async () => {
    localStorage.setItem("parallax-organize-panel", "1");
    const files = [
      { name: "x.mp3", path: "/r/a/x.mp3", kind: "audio" as const, size: 10, mtime: 0 },
      { name: "y.mp3", path: "/r/a/y.mp3", kind: "audio" as const, size: 10, mtime: 0 },
    ];
    const withFiles = { ...folder("/r/a"), direct: { ...ZERO, files: 2, audio: 2, bytes: 20 } };
    vi.mocked(api.getOrganizeFolder).mockImplementation(async (p: string) =>
      p === "/r/a" ? withFiles : folder(p),
    );
    vi.mocked(api.getOrganizeFiles).mockResolvedValue(files);
    vi.mocked(api.getOrganizeDetails).mockResolvedValue({ details: {} });
    renderAt(["/organize?path=/r/a"]);
    await screen.findByText("x.mp3");
    await new Promise((r) => setTimeout(r, 50));
    expect(api.getOrganizeTags).not.toHaveBeenCalled();
  });

  it("reads only the selected files' tags once several are selected", async () => {
    localStorage.setItem("parallax-organize-panel", "1");
    const files = ["x", "y", "z"].map((n) => ({
      name: `${n}.mp3`,
      path: `/r/a/${n}.mp3`,
      kind: "audio" as const,
      size: 10,
      mtime: 0,
    }));
    const withFiles = { ...folder("/r/a"), direct: { ...ZERO, files: 3, audio: 3, bytes: 30 } };
    vi.mocked(api.getOrganizeFolder).mockImplementation(async (p: string) =>
      p === "/r/a" ? withFiles : folder(p),
    );
    vi.mocked(api.getOrganizeFiles).mockResolvedValue(files);
    vi.mocked(api.getOrganizeDetails).mockResolvedValue({ details: {} });
    vi.mocked(api.getOrganizeTags).mockImplementation(async (paths: string[]) => ({
      tags: Object.fromEntries(
        paths.map((p) => [p, { fields: { title: "T" }, raw: {}, streams: [], truncated: false }]),
      ),
    }));
    renderAt(["/organize?path=/r/a"]);
    fireEvent.click(await screen.findByText("x.mp3"));
    fireEvent.click(await screen.findByText("y.mp3"));
    await screen.findByText(/2 selected/);
    await waitFor(() => expect(api.getOrganizeTags).toHaveBeenCalled());
    const asked = vi.mocked(api.getOrganizeTags).mock.calls.flatMap(([paths]) => paths);
    expect([...new Set(asked)].sort()).toEqual(["/r/a/x.mp3", "/r/a/y.mp3"]);
  });
});

describe("Organize while a scan is running", () => {
  it("a 409 'scanning' from the folder request is not an error: it retries and shows the folder", async () => {
    vi.mocked(api.getOrganizeFolder)
      .mockRejectedValueOnce(new Error('409: {"detail":"scanning"}'))
      .mockImplementation(async (p: string) => folder(p));
    renderAt(["/organize"]);
    await current("r");
    expect(screen.queryByText(/409/)).toBeNull();
    expect(api.getOrganizeFolder).toHaveBeenCalledTimes(2);
  }, 10_000);

  it("shows no error while the folder keeps answering 'scanning'", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    onTestFinished(() => void vi.useRealTimers());
    vi.mocked(api.getOrganizeFolder).mockRejectedValue(new Error('409: {"detail":"scanning"}'));
    renderAt(["/organize"]);
    await screen.findByText("Files");
    await act(() => vi.advanceTimersByTimeAsync(1800));
    expect(screen.queryByText(/409|scanning/i)).toBeNull();
    expect(screen.queryByText("This folder is gone")).toBeNull();
  }, 10_000);
});

describe("Organize scans again when opened", () => {
  const mp3 = (name: string) => ({
    name,
    path: `/r/a/${name}`,
    kind: "audio" as const,
    size: 10,
    mtime: 0,
  });
  let scan: ScanState;
  let subfolders: string[];
  let files: OrganizeFile[];
  let gone: boolean;

  beforeEach(() => {
    scan = { status: "running", folders_scanned: 1, root: "/r", refreshing: true };
    subfolders = ["b"];
    files = [mp3("x.mp3"), mp3("y.mp3")];
    gone = false;
    vi.mocked(api.startOrganizeScan).mockImplementation(async () => scan);
    vi.mocked(api.getOrganizeScan).mockImplementation(async () => scan);
    vi.mocked(api.getOrganizeFolder).mockImplementation(async (p: string) => {
      if (p !== "/r/a") return folder(p);
      if (gone) throw new Error("404: Path does not exist");
      return {
        ...folder(p),
        direct: { ...ZERO, files: files.length, audio: files.length, bytes: 20 },
        subfolders: subfolders.map((name) => ({
          name,
          path: `/r/a/${name}`,
          direct: ZERO,
          total: SOME,
        })),
      };
    });
    vi.mocked(api.getOrganizeFiles).mockImplementation(async () => {
      if (gone) throw new Error("404: Path does not exist");
      return files;
    });
    vi.mocked(api.getOrganizeDetails).mockResolvedValue({ details: {} });
    vi.mocked(api.getOrganizeTags).mockImplementation(async (paths: string[]) => ({
      tags: Object.fromEntries(
        paths.map((p) => [p, { fields: { title: p }, raw: {}, streams: [], truncated: false }]),
      ),
    }));
  });

  const finish = () => {
    scan = { status: "done", folders_scanned: 9, root: "/r", refreshing: false };
  };
  const finished = () => screen.findByText("9 folders indexed");

  it("shows the last listing while it scans, then what is on disk now", async () => {
    renderAt(["/before", "/organize?path=/r/a"]);
    await screen.findByText("x.mp3");
    finish();
    await finished();
    fireEvent.click(screen.getByText("browser back"));
    await waitFor(() => expect(screen.queryByText("x.mp3")).toBeNull());

    scan = { status: "running", folders_scanned: 1, root: "/r", refreshing: true };
    subfolders = ["b", "fresh"];
    files = [mp3("x.mp3"), mp3("z.mp3")];
    fireEvent.click(screen.getByText("browser forward"));
    await screen.findByText("y.mp3");
    expect(await screen.findByText(/Scanning/)).toBeTruthy();
    expect(api.startOrganizeScan).toHaveBeenCalledTimes(2);
    expect(api.startOrganizeScan).toHaveBeenLastCalledWith(false);
    expect(screen.queryByText("Mapping your folder")).toBeNull();
    expect(screen.queryByText("fresh")).toBeNull();

    finish();
    expect(await screen.findByText("fresh")).toBeTruthy();
    expect(await screen.findByText("z.mp3")).toBeTruthy();
    expect(screen.queryByText("y.mp3")).toBeNull();
    expect(loc()).toBe("/organize?path=/r/a");
  });

  it("refreshes a small folder whose scan ended before the first answer", async () => {
    finish();
    renderAt(["/before", "/organize?path=/r/a"]);
    await screen.findByText("x.mp3");
    fireEvent.click(screen.getByText("browser back"));
    await waitFor(() => expect(screen.queryByText("x.mp3")).toBeNull());
    subfolders = ["b", "fresh"];
    fireEvent.click(screen.getByText("browser forward"));
    expect(await screen.findByText("fresh")).toBeTruthy();
  });

  it("shows the mapping panel when there is no earlier scan to show", async () => {
    scan = { ...scan, refreshing: false };
    renderAt(["/organize?path=/r/a"]);
    expect(await screen.findByText("Mapping your folder")).toBeTruthy();
    expect(api.getOrganizeFolder).not.toHaveBeenCalled();
    finish();
    await screen.findByText("x.mp3");
  });

  it("keeps the selection, the staged edits and an open dialog when the scan ends", async () => {
    renderAt(["/organize?path=/r/a"]);
    fireEvent.click(await screen.findByText("x.mp3"));
    fireEvent.click(await screen.findByText("y.mp3"));
    fireEvent.click(await screen.findByRole("button", { name: /Tags/ }));
    const title = await screen.findByLabelText("Title");
    await waitFor(() => expect((title as HTMLInputElement).disabled).toBe(false));
    fireEvent.change(title, { target: { value: "Same title" } });
    fireEvent.blur(title);
    const tagsButton = () => screen.getByRole("button", { name: /Tags/ }).textContent;
    await waitFor(() => expect(tagsButton()).toContain("2 edited"));
    fireEvent.click(screen.getByRole("button", { name: /^Rename$/ }));
    fireEvent.change(await screen.findByLabelText("Find"), { target: { value: "typed" } });

    files = [...files, mp3("z.mp3")];
    finish();
    await screen.findByText("z.mp3");
    expect(screen.getByText("Rename 2 files")).toBeTruthy();
    expect((screen.getByLabelText("Find") as HTMLInputElement).value).toBe("typed");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(await screen.findByText(/2 selected/)).toBeTruthy();
    expect(tagsButton()).toContain("2 edited");
  });

  it("says the open folder is gone, with none of its files still selected", async () => {
    renderAt(["/organize?path=/r/a"]);
    fireEvent.click(await screen.findByText("x.mp3"));
    await screen.findByText(/1 selected/);
    gone = true;
    finish();
    expect(await screen.findByText("This folder is gone")).toBeTruthy();
    expect(screen.queryByText(/1 selected/)).toBeNull();
  });

  it("starts one scan under StrictMode, and none when it ends or a folder is opened", async () => {
    renderAt(["/organize?path=/r/a"], StrictMode);
    await screen.findByText("x.mp3");
    finish();
    await finished();
    fireEvent.click(screen.getByRole("link", { name: /^b/ }));
    await current("b");
    expect(api.startOrganizeScan).toHaveBeenCalledTimes(1);
  });
});
