// @vitest-environment jsdom
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import type { ObsFolder } from "@/types/observatory";
import { FavoriteFolderTile } from "./FavoriteFolderTile";
import { FolderCard } from "./FolderCard";
import { FolderHero } from "./FolderHero";

const folder = (color: string | null): ObsFolder => ({
  relPath: "Trips",
  name: "Trips",
  alias: null,
  cover: null,
  coverPicked: false,
  latest: null,
  color,
  counts: { video: 0, image: 2, audio: 0, folders: 0 },
});

const cover = (el: HTMLElement) => el.style.getPropertyValue("--ob-cover");

describe("the cover colour reaches the card, the hero and the favorite tile", () => {
  it("FolderCard sets --ob-cover from the folder's colour", () => {
    render(<FolderCard folder={folder("#336699")} onOpen={() => {}} />);
    expect(cover(screen.getByRole("button"))).toBe("#336699");
  });

  it.each([null, "rose"])("FolderCard leaves it unset (accent fallback) for %j", (color) => {
    cleanup();
    render(<FolderCard folder={folder(color)} onOpen={() => {}} />);
    expect(cover(screen.getByRole("button"))).toBe("");
  });

  it("FolderHero sets --ob-cover from the folder's colour", () => {
    const { container } = render(
      <MemoryRouter>
        <FolderHero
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
      <FavoriteFolderTile label="Trips" entries={[]} color="#00aa88" onOpen={() => {}} />,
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
