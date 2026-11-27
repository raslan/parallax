// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ObsEntry } from "@/types/observatory";
import { CoverPicker } from "./CoverPicker";

afterEach(cleanup);

const e = (name: string, extra: Partial<ObsEntry> = {}): ObsEntry => ({
  relPath: `F/${name}`,
  name,
  kind: "image",
  size: 1,
  mtime: 0,
  width: 10,
  height: 10,
  duration: null,
  orientation: null,
  takenAt: null,
  missing: false,
  favorite: false,
  ...extra,
});

describe("CoverPicker", () => {
  const entries = [
    e("a.jpg"),
    e("b.mp4", { kind: "video", duration: 4 }),
    e("c.mp3", { kind: "audio", width: null, height: null, duration: 5 }),
    e("gone.jpg", { missing: true }),
  ];

  it("offers photos and videos only, marks the current cover and chooses one", () => {
    const onChoose = vi.fn();
    render(
      <CoverPicker
        rootId={1}
        open
        onOpenChange={() => {}}
        entries={entries}
        cover="F/a.jpg"
        onChoose={onChoose}
      />,
    );
    expect(screen.queryByRole("button", { name: "c.mp3" })).toBeNull();
    expect(screen.queryByRole("button", { name: "gone.jpg" })).toBeNull();
    expect(screen.getByRole("button", { name: "a.jpg" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "b.mp4" }));
    expect(onChoose).toHaveBeenCalledWith("F/b.mp4");
  });

  it("mounts a window of a 7,000-entry folder and reveals more on request", () => {
    const many = Array.from({ length: 7000 }, (_, i) => e(`p${i}.jpg`));
    render(
      <CoverPicker
        rootId={1}
        open
        onOpenChange={() => {}}
        entries={many}
        cover={null}
        onChoose={() => {}}
      />,
    );
    const grid = () => screen.getAllByRole("button", { name: /^p\d+\.jpg$/ }).length;
    expect(grid()).toBe(200);
    fireEvent.click(screen.getByRole("button", { name: /Show more/ }));
    expect(grid()).toBe(400);
  });

  it("starts over each time it opens", () => {
    const many = Array.from({ length: 450 }, (_, i) => e(`p${i}.jpg`));
    const ui = (open: boolean) => (
      <CoverPicker
        rootId={1}
        open={open}
        onOpenChange={() => {}}
        entries={many}
        cover={null}
        onChoose={() => {}}
      />
    );
    const { rerender } = render(ui(true));
    fireEvent.click(screen.getByRole("button", { name: /Show more/ }));
    expect(screen.getAllByRole("button", { name: /^p\d+\.jpg$/ }).length).toBe(400);
    rerender(ui(false));
    rerender(ui(true));
    expect(screen.getAllByRole("button", { name: /^p\d+\.jpg$/ }).length).toBe(200);
  });

  it("shows the current cover even when it is past the first window", () => {
    const many = Array.from({ length: 1000 }, (_, i) => e(`p${i}.jpg`));
    render(
      <CoverPicker
        rootId={1}
        open
        onOpenChange={() => {}}
        entries={many}
        cover="F/p450.jpg"
        onChoose={() => {}}
      />,
    );
    const current = screen.getByRole("button", { name: "p450.jpg" });
    expect(current.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getAllByRole("button", { name: /^p\d+\.jpg$/ }).length).toBe(600);
  });

  it("moves focus to the first new tile when the window grows", () => {
    const many = Array.from({ length: 450 }, (_, i) => e(`p${i}.jpg`));
    render(
      <CoverPicker
        rootId={1}
        open
        onOpenChange={() => {}}
        entries={many}
        cover={null}
        onChoose={() => {}}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Show more/ }));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "p200.jpg" }));
    fireEvent.click(screen.getByRole("button", { name: /Show more/ }));
    expect(screen.queryByRole("button", { name: /Show more/ })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "p400.jpg" }));
  });

  it("explains an empty folder", () => {
    render(
      <CoverPicker
        rootId={1}
        open
        onOpenChange={() => {}}
        entries={[]}
        cover={null}
        onChoose={() => {}}
      />,
    );
    expect(screen.getByText("There are no photos or videos here.")).toBeTruthy();
  });

  it("Auto clears the cover", () => {
    const onChoose = vi.fn();
    render(
      <CoverPicker
        rootId={1}
        open
        onOpenChange={() => {}}
        entries={entries}
        cover="F/a.jpg"
        onChoose={onChoose}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Auto" }));
    expect(onChoose).toHaveBeenCalledWith(null);
  });
});
