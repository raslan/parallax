// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, waitFor, fireEvent } from "@testing-library/react";

vi.mock("@/lib/api", () => ({ api: { fsBrowse: vi.fn() } }));
vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);

import { api } from "@/lib/api";
import { DirPicker } from "./DirPicker";

afterEach(cleanup);

describe("DirPicker", () => {
  it("opens at the nearest folder that exists when the start is missing", async () => {
    vi.mocked(api.fsBrowse).mockImplementation(async (path: string) => {
      if (path === "/media") return { path: "/media", parent: "/", dirs: ["movies"] };
      throw new Error("Not a directory");
    });
    render(<DirPicker initialPath="/media/shows/deep" onSelect={() => {}} onClose={() => {}} />);

    await waitFor(() => expect(screen.getAllByText("/media").length).toBeGreaterThan(0));
    expect(vi.mocked(api.fsBrowse).mock.calls.map((c) => c[0])).toEqual([
      "/media/shows/deep",
      "/media/shows",
      "/media",
    ]);
  });

  it("stops at root", async () => {
    vi.mocked(api.fsBrowse).mockResolvedValue({ path: "/lib", parent: "/", dirs: [] });
    render(<DirPicker initialPath="/lib" root="/lib" onSelect={() => {}} onClose={() => {}} />);

    await screen.findByText("No subdirectories");
    const up = screen.getByRole("button", { name: "Parent folder" }) as HTMLButtonElement;
    expect(up.disabled).toBe(true);
  });

  it.each([
    ["/lib", true],
    [undefined, false],
  ])("with root %s asks for scanned folders only: %s", async (root, scannedOnly) => {
    vi.mocked(api.fsBrowse).mockClear();
    vi.mocked(api.fsBrowse).mockResolvedValue({ path: "/lib", parent: "/", dirs: [] });
    render(<DirPicker initialPath="/lib" root={root} onSelect={() => {}} onClose={() => {}} />);

    await screen.findByText("No subdirectories");
    expect(api.fsBrowse).toHaveBeenCalledWith("/lib", scannedOnly);
  });

  it.each(["/elsewhere", "/library2"])("refuses %s when root is /lib", async (outside) => {
    vi.mocked(api.fsBrowse).mockImplementation(async (path: string) => ({
      path,
      parent: "/",
      dirs: [],
    }));
    const onSelect = vi.fn();
    render(<DirPicker initialPath="/lib" root="/lib" onSelect={onSelect} onClose={() => {}} />);
    await screen.findByText("No subdirectories");

    fireEvent.change(screen.getByPlaceholderText("Or type a path…"), {
      target: { value: outside },
    });
    fireEvent.click(screen.getByRole("button", { name: "Go" }));

    await screen.findByText("Pick a folder inside /lib");
    fireEvent.click(screen.getByRole("button", { name: /^Select/ }));
    expect(onSelect).toHaveBeenCalledWith("/lib");
  });
});
