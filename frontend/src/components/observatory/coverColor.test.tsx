// @vitest-environment jsdom
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import type { ObsFolder } from "@/types/observatory";
import { FavoriteFolderTile } from "./FavoriteFolderTile";
import { FolderHero } from "./FolderHero";

const folder = (color: string | null): ObsFolder => ({
  relPath: "Trips",
  name: "Trips",
  alias: null,
  cover: null,
  coverPicked: false,
  color,
  counts: { video: 0, image: 2, audio: 0, folders: 0 },
  inside: { video: 0, image: 2, audio: 0 },
});

const cover = (el: HTMLElement) => el.style.getPropertyValue("--ob-cover");

describe("the cover colour reaches the hero and the favorite tile", () => {
  it("FolderHero sets --ob-cover from the folder's colour", () => {
    const { container } = render(
      <MemoryRouter>
        <FolderHero
          rootId={1}
          folder={folder("#aa5500")}
          breadcrumbs={[{ relPath: "", name: "Library" }]}
          coverPath={null}
          onNavigate={() => {}}
          onRename={() => {}}
          onChooseCover={() => {}}
          onReset={() => {}}
        />
      </MemoryRouter>,
    );
    expect(cover(container.querySelector("section") as HTMLElement)).toBe("#aa5500");
  });

  it("FavoriteFolderTile sets --ob-cover from its colour", () => {
    const { container } = render(
      <FavoriteFolderTile
        rootId={1}
        label="Trips"
        entries={[]}
        color="#00aa88"
        onOpen={() => {}}
      />,
    );
    expect(cover(container.querySelector("[data-ob-collage]") as HTMLElement)).toBe("#00aa88");
  });
});

describe("data colours never appear as literals in Observatory source", () => {
  const pages = resolve(__dirname, "../../pages/observatory");
  const dirs = [__dirname, pages, resolve(__dirname, "../../lib")];
  const files = dirs.flatMap((d) =>
    readdirSync(d)
      .filter(
        (f) =>
          (d !== resolve(__dirname, "../../lib") || /observatory/i.test(f)) && /\.tsx?$/.test(f),
      )
      .filter((f) => !/\.test\./.test(f))
      .map((f) => resolve(d, f)),
  );

  it("finds files to scan", () => {
    expect(files.length).toBeGreaterThan(10);
  });

  it.each(files)("%s has no #hex colour literal", (file) => {
    expect(readFileSync(file, "utf8")).not.toMatch(/#[0-9a-f]{6}\b/i);
  });
});
