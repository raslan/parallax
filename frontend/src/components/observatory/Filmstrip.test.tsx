// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import type { ObsEntry } from "@/types/observatory";
import { Filmstrip } from "./Filmstrip";

const entries: ObsEntry[] = Array.from({ length: 60 }, (_, i) => ({
  relPath: `p/${i}.jpg`,
  name: `${i}.jpg`,
  kind: "image",
  size: 1,
  mtime: 0,
  width: 4000,
  height: 3000,
  duration: null,
  orientation: 1,
  takenAt: null,
  missing: false,
  favorite: false,
}));
const scrolled: { name: string | null; options: unknown }[] = [];

beforeEach(() => {
  scrolled.length = 0;
  // jsdom has no layout, so no scrollIntoView.
  Element.prototype.scrollIntoView = vi.fn(function (this: Element, options) {
    scrolled.push({ name: this.getAttribute("aria-label"), options });
  });
});
afterEach(() => {
  cleanup();
  Reflect.deleteProperty(Element.prototype, "scrollIntoView");
});

describe("Filmstrip", () => {
  it("keeps the current thumbnail in view: a narrow screen shows only a few of them", () => {
    const strip = (index: number) => (
      <Filmstrip entries={entries} index={index} rootId={1} onSelect={vi.fn()} />
    );
    const { rerender } = render(strip(0));
    const centred = { block: "nearest", inline: "center" };
    expect(scrolled.at(-1)).toEqual({ name: "0.jpg", options: centred });
    rerender(strip(30));
    expect(scrolled.at(-1)).toEqual({ name: "30.jpg", options: centred });
    expect(screen.getByRole("button", { name: "30.jpg" }).getAttribute("aria-current")).toBe(
      "true",
    );
  });
});
