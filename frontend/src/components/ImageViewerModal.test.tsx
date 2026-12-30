// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

const found = vi.hoisted(() => ({ clips: {} as Record<number, unknown> }));
vi.mock("@/hooks/useLiveClips", () => ({
  useLiveClips: (ids: number[]) => ({
    clips: Object.fromEntries(ids.filter((id) => id in found.clips).map((id) => [id, {}])),
    ready: true,
    settled: true,
  }),
}));

vi.mock("@/hooks/useFileDetails", () => ({
  useFileDetails: (kind: string, id: number) => ({
    data: { path: `${kind} ${id}`, tools: { ffprobe: { data: null, error: `${kind} ${id}` } } },
  }),
}));

import { ImageViewerModal } from "./ImageViewerModal";

const img = { id: 7, path: "/p/a.heic", filename: "a.heic", width: 10, height: 10, size: 1 };

afterEach(() => {
  cleanup();
  found.clips = {};
});

describe("ImageViewerModal", () => {
  it("a plain image has no Live toggle", () => {
    render(<ImageViewerModal img={img} onClose={() => {}} />);
    expect(screen.queryByRole("button", { name: "Play Live Photo" })).toBeNull();
  });

  it("a Live Photo has a toggle that plays its clip", () => {
    found.clips = { 7: {} };
    render(<ImageViewerModal img={img} onClose={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Play Live Photo" }));
    expect(screen.getByTestId("live-clip").getAttribute("src")).toBe("/api/images/7/live");
  });

  it("a file outside the library is never looked up as a Live Photo", () => {
    found.clips = { 7: {} };
    render(<ImageViewerModal img={img} src="/x.jpg" onClose={() => {}} />);
    expect(screen.queryByRole("button", { name: "Play Live Photo" })).toBeNull();
  });
});

describe("ImageViewerModal as a dialog", () => {
  it("is a labelled modal dialog that closes on Escape and returns focus", async () => {
    const opener = document.createElement("button");
    document.body.append(opener);
    opener.focus();
    const onClose = vi.fn();
    const { unmount } = render(<ImageViewerModal img={img} onClose={onClose} />);
    const dialog = screen.getByRole("dialog", { name: "a.heic" });
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(document.activeElement).toBe(dialog);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
    unmount();
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });
});

describe("ImageViewerModal file details", () => {
  it("opens and closes the details of a library image", () => {
    render(<ImageViewerModal img={img} onClose={() => {}} />);
    const button = screen.getByRole("button", { name: "File details" });
    expect(screen.queryByRole("region", { name: "File details" })).toBeNull();
    fireEvent.click(button);
    expect(screen.getByText("image 7")).toBeTruthy();
    fireEvent.click(button);
    expect(screen.queryByRole("region", { name: "File details" })).toBeNull();
  });

  it("offers none for a file outside the library", () => {
    render(<ImageViewerModal img={img} src="/x.jpg" onClose={() => {}} />);
    expect(screen.queryByRole("button", { name: "File details" })).toBeNull();
  });
});
