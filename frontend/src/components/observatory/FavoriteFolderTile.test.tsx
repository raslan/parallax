// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import type { ObsEntry } from "@/types/observatory";
import { FavoriteFolderTile } from "./FavoriteFolderTile";

afterEach(cleanup);

const entry = (name: string, over: Partial<ObsEntry> = {}) =>
  ({ relPath: `Trips/${name}`, name, kind: "image", missing: false, ...over }) as ObsEntry;

const tile = (entries: ObsEntry[]) =>
  render(<FavoriteFolderTile label="Trips" rootId={1} entries={entries} onOpen={() => {}} />)
    .container;

const sources = (container: HTMLElement) =>
  [...container.querySelectorAll("img")].map((img) =>
    decodeURIComponent(img.getAttribute("src") ?? ""),
  );

describe("FavoriteFolderTile", () => {
  it.each([1, 2, 3, 4, 6])("shows only the favorites themselves, %i of them", (count) => {
    const entries = Array.from({ length: count }, (_, i) => entry(`${i}.jpg`));
    const container = tile(entries);
    const shown = Math.min(count, 4);
    expect(container.querySelectorAll("[data-ob-collage] > *")).toHaveLength(shown);
    expect(sources(container)).toHaveLength(shown);
    sources(container).forEach((src, i) => expect(src).toContain(`Trips/${i}.jpg`));
  });

  it("fills its column: a button otherwise shrinks to the length of its name", () => {
    expect(tile([entry("a.jpg")]).querySelector("button")!.classList).toContain("w-full");
  });

  it("leaves a missing favorite's cell to the tint", () => {
    const container = tile([entry("a.jpg"), entry("gone.jpg", { missing: true })]);
    expect(container.querySelectorAll("[data-ob-collage] > *")).toHaveLength(2);
    expect(sources(container)).toHaveLength(1);
  });
});
