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
