// @vitest-environment jsdom
import { type ComponentProps } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  api: { fsBrowse: vi.fn(), fsFolders: vi.fn() },
}));

import { api } from "@/lib/api";
import { stubLayout } from "@/test-layout";
import { DiskFolderPicker } from "./DiskFolderPicker";

const DISK: Record<string, string[]> = {
  "/": ["media", "srv"],
  "/media": ["films", "talks"],
  "/media/films": [],
  "/media/talks": ["2024"],
  "/media/talks/2024": [],
  "/srv": ["files"],
  "/srv/files": [],
  "/odd": ["a\nb", "b1", "b2"],
  "/odd/a\nb": [],
  "/odd/b1": [],
  "/odd/b2": [],
  "/lib": ["away", "shows"],
  "/lib/shows": [],
  "/library2": [],
};
const LINKS: Record<string, string> = { "/lib/away": "/srv/files" };

const browse = async (asked: string) => {
  const path = asked.replace(/(.)\/$/, "$1");
  const real = LINKS[path] ?? path;
  const dirs = DISK[real];
  if (!dirs) throw new Error('404: {"detail":"Not a directory"}');
  return { path: real, parent: null, dirs };
};

beforeAll(() => stubLayout());
beforeEach(() => {
  vi.mocked(api.fsBrowse).mockReset().mockImplementation(browse);
  vi.mocked(api.fsFolders).mockReset().mockResolvedValue(undefined);
});
afterEach(cleanup);

function open(props: Partial<ComponentProps<typeof DiskFolderPicker>> = {}) {
  const onSelect = vi.fn();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={client}>
      <DiskFolderPicker onSelect={onSelect} onClose={() => {}} {...props} />
    </QueryClientProvider>,
  );
  return { onSelect, ...view };
}

const row = (name: string) => screen.findByRole("treeitem", { name });
const select = () => screen.getByRole<HTMLButtonElement>("button", { name: /^Select/ });
const type = (text: string) => {
  const box = screen.getByRole("searchbox");
  fireEvent.change(box, { target: { value: text } });
  return box;
};
const goTo = (path: string) => fireEvent.keyDown(type(path), { key: "Enter", keyCode: 13 });

describe("where it starts", () => {
  it("opens at the nearest folder that exists", async () => {
    open({ initialPath: "/media/shows/deep" });
    expect((await row("/media")).getAttribute("aria-selected")).toBe("true");
    expect(vi.mocked(api.fsBrowse).mock.calls.map((c) => c[0])).toEqual([
      "/media/shows/deep",
      "/media/shows",
      "/media",
    ]);
  });

  it("shows a start inside /media from /media down", async () => {
    open({ initialPath: "/media/talks/2024" });
    expect((await row("2024")).getAttribute("aria-selected")).toBe("true");
    expect(await row("films")).toBeTruthy();
    expect(screen.getByText("/media/talks/2024")).toBeTruthy();
  });

  it("starts elsewhere at that folder, and goes up a level at a time to the root", async () => {
    open({ initialPath: "/srv/files" });
    await row("/srv/files");
    fireEvent.click(screen.getByRole("button", { name: "Up one level" }));
    await row("/srv");
    fireEvent.click(screen.getByRole("button", { name: "Up one level" }));
    await row("/");
    expect(await row("media")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Up one level" })).toBeNull();
  });
});

describe("with a root", () => {
  it("cannot go above it", async () => {
    open({ initialPath: "/lib", root: "/lib" });
    await row("/lib");
    expect(screen.queryByRole("button", { name: "Up one level" })).toBeNull();
  });

  it.each([
    ["/lib", true],
    [undefined, false],
  ])("%s asks for scanned folders only: %s", async (root, scannedOnly) => {
    open({ initialPath: "/lib", root });
    await row("/lib");
    expect(api.fsBrowse).toHaveBeenCalledWith("/lib", scannedOnly);
  });

  it.each(["/srv", "/library2"])("refuses the typed path %s", async (outside) => {
    const { onSelect } = open({ initialPath: "/lib", root: "/lib" });
    await row("/lib");
    goTo(outside);
    await screen.findByText("Pick a folder inside /lib");
    fireEvent.click(select());
    expect(onSelect).toHaveBeenCalledWith("/lib");
  });

  it("refuses a link that leads out of it", async () => {
    open({ initialPath: "/lib", root: "/lib" });
    fireEvent.click(await row("away"));
    await screen.findByText("Pick a folder inside /lib");
    expect(select().disabled).toBe(true);
    fireEvent.click(await row("shows"));
    await waitFor(() => expect(select().disabled).toBe(false));
    expect(screen.queryByText("Pick a folder inside /lib")).toBeNull();
  });
});

describe("picking", () => {
  it("hands back the folder a link leads to", async () => {
    const { onSelect } = open({ initialPath: "/lib" });
    fireEvent.click(await row("away"));
    await waitFor(() => expect(select().disabled).toBe(false));
    expect(select().textContent).toBe('Select "away"');
    fireEvent.click(select());
    expect(onSelect).toHaveBeenCalledWith("/srv/files");
  });

  it("says on the row why a folder does not open, and keeps the rest working", async () => {
    vi.mocked(api.fsBrowse).mockImplementation(async (path) => {
      if (path === "/media/films") throw new Error('403: {"detail":"Permission denied"}');
      return browse(path);
    });
    open();
    fireEvent.click(await row("films"));
    await waitFor(async () =>
      expect(within(await row("films")).getByText("Permission denied")).toBeTruthy(),
    );
    expect(screen.getAllByText("Permission denied")).toHaveLength(2);
    expect(select().disabled).toBe(true);
    fireEvent.click(await row("talks"));
    expect(await row("2024")).toBeTruthy();
  });

  it("keeps folders apart when a name holds a line break", async () => {
    const { onSelect } = open({ initialPath: "/odd" });
    fireEvent.click(await screen.findByRole("treeitem", { name: /^a\s+b$/ }));
    for (const name of ["b1", "b2", "b1"]) fireEvent.click(await row(name));
    await waitFor(() => expect(select().disabled).toBe(false));
    fireEvent.click(select());
    expect(onSelect).toHaveBeenCalledWith("/odd/b1");
  });

  it("lets a later choice win over a typed path that is slow to open", async () => {
    let answer: () => void = () => {};
    vi.mocked(api.fsBrowse).mockImplementation((path) =>
      path === "/srv/files"
        ? new Promise((r) => (answer = () => r({ path, parent: null, dirs: [] })))
        : browse(path),
    );
    open();
    await row("/media");
    goTo("/srv/files");
    fireEvent.click(await row("films"));
    await act(async () => answer());
    expect((await row("films")).getAttribute("aria-selected")).toBe("true");
  });

  it("goes to a typed path, or says why not", async () => {
    open();
    await row("/media");
    goTo("/media/talks/2024/");
    expect((await row("2024")).getAttribute("aria-selected")).toBe("true");
    goTo("/nowhere");
    await screen.findByText("Not a directory");
    goTo("/srv/files");
    await row("/srv/files");
    expect(screen.queryByText("Not a directory")).toBeNull();
  });
});

describe("searching the disk", () => {
  it("walks once, on the first search, and shows matches as they arrive", async () => {
    let send: (paths: string[]) => void = () => {};
    let finish: () => void = () => {};
    vi.mocked(api.fsFolders).mockImplementation((_path, _scanned, onBatch) => {
      send = onBatch;
      return new Promise((resolve) => {
        finish = () => resolve(undefined);
      });
    });
    open();
    await row("/media");
    expect(api.fsFolders).not.toHaveBeenCalled();
    type("20");
    type("202");
    expect(api.fsFolders).toHaveBeenCalledTimes(1);
    expect(vi.mocked(api.fsFolders).mock.calls[0]?.slice(0, 2)).toEqual(["/media", false]);
    act(() => send(["talks", "talks/2024"]));
    fireEvent.click(await row("2024"));
    expect(screen.getByText(/^Still looking/)).toBeTruthy();
    await act(async () => finish());
    expect(screen.queryByText(/^Still looking/)).toBeNull();
    type("");
    expect((await row("2024")).getAttribute("aria-selected")).toBe("true");
    expect(api.fsFolders).toHaveBeenCalledTimes(1);
  });

  it("stops the walk when it closes", async () => {
    vi.mocked(api.fsFolders).mockReturnValue(new Promise(() => {}));
    const { unmount } = open();
    await row("/media");
    type("x");
    const signal = vi.mocked(api.fsFolders).mock.calls[0]?.[3];
    expect(signal?.aborted).toBe(false);
    unmount();
    expect(signal?.aborted).toBe(true);
  });

  it("says when the list broke off, keeps what came, and retries", async () => {
    vi.mocked(api.fsFolders).mockImplementationOnce(async (_p, _s, onBatch) => {
      onBatch(["talks"]);
      throw new Error("network");
    });
    open();
    await row("/media");
    type("tal");
    await screen.findByText("The list is incomplete. Search again to retry.");
    expect(await row("talks")).toBeTruthy();
    type("talk");
    await waitFor(() =>
      expect(screen.queryByText("The list is incomplete. Search again to retry.")).toBeNull(),
    );
    expect(api.fsFolders).toHaveBeenCalledTimes(2);
  });
});
