// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import type { ObsEntry } from "@/types/observatory";
import { EntryTile } from "./EntryTile";

afterEach(cleanup);

const entry = (over: Partial<ObsEntry> = {}): ObsEntry => ({
  relPath: "Travel/Iceland/black-sand-beach.jpg",
  name: "black-sand-beach.jpg",
  kind: "image",
  size: 1,
  mtime: 1,
  width: 4000,
  height: 3000,
  duration: null,
  orientation: 1,
  takenAt: null,
  missing: false,
  favorite: false,
  ...over,
});

describe("EntryTile", () => {
  it("puts the file name under the thumbnail, truncated, with the full name as its title", () => {
    render(<EntryTile rootId={1} entry={entry()} onOpen={() => {}} />);
    const name = screen.getByTitle("black-sand-beach.jpg");
    expect(name.textContent).toBe("black-sand-beach.jpg");
    expect(name.className).toContain("truncate");
    expect(name.className).toContain("text-muted-foreground");
    const image = document.querySelector("img")!;
    expect(image.compareDocumentPosition(name) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("keeps a 300-character non-ASCII name whole in the title and one ellipsised line", () => {
    const long = `${"日本語のファイル名 — café ".repeat(12)}end.jpg`.slice(0, 300);
    render(<EntryTile rootId={1} entry={entry({ name: long })} onOpen={() => {}} />);
    const name = screen.getByTitle(long);
    expect(name.textContent).toBe(long);
    expect(name.className).toContain("truncate");
  });

  it("enters with a capped stagger and lifts on hover, except a missing file", () => {
    const { unmount } = render(
      <EntryTile rootId={1} entry={entry()} enterIndex={9} onOpen={() => {}} />,
    );
    const tile = document.querySelector(".animate-ob-rise") as HTMLElement;
    expect(tile.className).toContain("stagger");
    expect(tile.className).toContain("ob-lift");
    // A hover *animation* would replace the enter animation and replay it on hover-off.
    expect(tile.className).not.toContain("hover:animate");
    expect(tile.style.getPropertyValue("--stagger")).toBe("4");
    unmount();
    render(<EntryTile rootId={1} entry={entry({ missing: true })} onOpen={() => {}} />);
    const missing = document.querySelector(".animate-ob-rise") as HTMLElement;
    expect(missing.className).toContain("opacity-40");
    expect(missing.className).not.toContain("ob-lift");
  });

  it("opens the entry from its name or its thumbnail", () => {
    const onOpen = vi.fn();
    render(<EntryTile rootId={1} entry={entry()} onOpen={onOpen} />);
    screen.getByRole("button", { name: "black-sand-beach.jpg" }).click();
    expect(onOpen).toHaveBeenCalledTimes(1);
  });
});
