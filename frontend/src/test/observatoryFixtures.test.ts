import { describe, expect, it } from "vitest";
import { fixtureObservatoryApi as observatoryApi } from "./mockObservatoryApi";

describe("observatoryApi (fixtures)", () => {
  it("resolves the root folder with breadcrumbs, subfolders and entries", async () => {
    const view = await observatoryApi.folder("", {}, 1);
    expect(view.folder.relPath).toBe("");
    expect(view.breadcrumbs).toHaveLength(1);
    expect(view.subfolders.length).toBeGreaterThan(2);
  });

  it("resolves a nested folder and rejects an unknown one", async () => {
    const view = await observatoryApi.folder("Travel/Japan 2023", {}, 1);
    expect(view.breadcrumbs.map((b) => b.relPath)).toEqual(["", "Travel", "Travel/Japan 2023"]);
    await expect(observatoryApi.folder("nope", {}, 1)).rejects.toThrow("404");
  });

  it("has a 7,000-entry folder and filters it by kind", async () => {
    const all = await observatoryApi.folder("Archive/Phone dump", {}, 1);
    expect(all.entries).toHaveLength(7000);
    const videos = await observatoryApi.folder("Archive/Phone dump", { kind: "video" }, 1);
    expect(videos.entries.length).toBeGreaterThan(0);
    expect(videos.entries.every((e) => e.kind === "video")).toBe(true);
  });

  it("sorts by size descending", async () => {
    const view = await observatoryApi.folder("Archive/Phone dump", { sort: "size" }, 1);
    expect(view.entries[0]!.size).toBeGreaterThanOrEqual(view.entries[1]!.size);
  });

  it("groups a search for rain by kind", async () => {
    const res = await observatoryApi.search("rain", 1);
    expect(res.video.length).toBeGreaterThan(0);
    expect(res.image.length).toBeGreaterThan(0);
    expect(res.audio.length).toBeGreaterThan(0);
    for (const e of [...res.video, ...res.image, ...res.audio]) {
      expect(e.name.toLowerCase()).toContain("rain");
    }
    expect(res.video.every((e) => e.kind === "video")).toBe(true);
  });

  it("reflects setFavorite in favorites(1)", async () => {
    const path = "Travel/Iceland/black-sand-beach.jpg";
    await observatoryApi.setFavorite(path, true, 1);
    expect((await observatoryApi.favorites(1)).map((e) => e.relPath)).toContain(path);
    await observatoryApi.setFavorite(path, false, 1);
    expect((await observatoryApi.favorites(1)).map((e) => e.relPath)).not.toContain(path);
  });

  it("sets and clears a folder alias", async () => {
    await observatoryApi.setAlias("Travel", "Trips", 1);
    expect((await observatoryApi.folder("Travel", {}, 1)).folder.alias).toBe("Trips");
    await observatoryApi.setAlias("Travel", null, 1);
    expect((await observatoryApi.folder("Travel", {}, 1)).folder.alias).toBeNull();
  });

  it("sets and clears a folder cover", async () => {
    const cover = "Travel/Iceland/black-sand-beach.jpg";
    await observatoryApi.setCover("Travel/Iceland", cover, 1);
    const picked = (await observatoryApi.folder("Travel/Iceland", {}, 1)).folder;
    expect(picked).toMatchObject({ cover, coverPicked: true });
    await observatoryApi.setCover("Travel/Iceland", null, 1);
    // Back to automatic: the newest photo or video inside, which is some other file.
    const auto = (await observatoryApi.folder("Travel/Iceland", {}, 1)).folder;
    expect(auto.coverPicked).toBe(false);
    expect(auto.cover).not.toBeNull();
    expect(auto.cover).not.toBe(cover);
  });

  it("keeps a missing file's favorite flag", async () => {
    const favs = await observatoryApi.favorites(1);
    const gone = favs.find((e) => e.missing);
    expect(gone).toBeDefined();
    expect(gone!.favorite).toBe(true);
  });

  it("serves two libraries with different trees, each only by its own id", async () => {
    const roots = await observatoryApi.roots();
    expect(roots.map((r) => [r.id, r.name])).toEqual([
      [1, "Observatory"],
      [2, "Podcasts"],
    ]);
    const first = await observatoryApi.folder("", {}, 1);
    const second = await observatoryApi.folder("", {}, 2);
    expect(second.subfolders.map((f) => f.name).sort()).toEqual(["Episodes", "Recipes", "Travel"]);
    expect(first.subfolders.map((f) => f.name)).not.toContain("Recipes");
    await expect(observatoryApi.folder("Recipes", {}, 1)).rejects.toThrow("404");
    await expect(observatoryApi.folder("Travel", {}, 7)).rejects.toThrow("404");
    expect((await observatoryApi.favorites(2)).map((e) => e.relPath)).toEqual([
      "Episodes/Pilot.mp3",
    ]);
    expect((await observatoryApi.search("rain", 2)).audio).toHaveLength(0);
    expect((await observatoryApi.search("rain", 1)).audio.length).toBeGreaterThan(0);
  });

  it("lists the removed libraries", async () => {
    expect((await observatoryApi.removedRoots()).map((r) => r.name)).toEqual(["Old phone dump"]);
  });

  it("returns 1024 peaks for audio", async () => {
    const peaks = await observatoryApi.peaks("Audio/Field recordings/rain on tin roof.flac", 1);
    expect(peaks).toHaveLength(1024);
    expect(Math.max(...peaks)).toBeLessThanOrEqual(255);
  });

  it("is deterministic and has odd names and extreme aspects", async () => {
    const a = await observatoryApi.folder("Odd names", {}, 1);
    const b = await observatoryApi.folder("Odd names", {}, 1);
    expect(a.entries).toEqual(b.entries);
    expect(a.entries.some((e) => /\P{ASCII}/u.test(e.name))).toBe(true);
    expect(a.entries.some((e) => e.name.length > 120)).toBe(true);
    const ratios = a.entries.filter((e) => e.width && e.height).map((e) => e.width! / e.height!);
    expect(Math.max(...ratios)).toBeGreaterThan(3);
    expect(a.entries.some((e) => e.orientation === 6 || e.orientation === 8)).toBe(true);
  });
});
