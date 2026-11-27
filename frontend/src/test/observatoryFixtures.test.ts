import { describe, expect, it } from "vitest";
import { fixtureObservatoryApi as observatoryApi } from "./mockObservatoryApi";

describe("observatoryApi (fixtures)", () => {
  it("resolves the root folder with breadcrumbs, subfolders and entries", async () => {
    const view = await observatoryApi.folder("");
    expect(view.folder.relPath).toBe("");
    expect(view.breadcrumbs).toHaveLength(1);
    expect(view.subfolders.length).toBeGreaterThan(2);
  });

  it("resolves a nested folder and rejects an unknown one", async () => {
    const view = await observatoryApi.folder("Travel/Japan 2023");
    expect(view.breadcrumbs.map((b) => b.relPath)).toEqual(["", "Travel", "Travel/Japan 2023"]);
    await expect(observatoryApi.folder("nope")).rejects.toThrow("404");
  });

  it("has a 7,000-entry folder and filters it by kind", async () => {
    const all = await observatoryApi.folder("Archive/Phone dump");
    expect(all.entries).toHaveLength(7000);
    const videos = await observatoryApi.folder("Archive/Phone dump", { kind: "video" });
    expect(videos.entries.length).toBeGreaterThan(0);
    expect(videos.entries.every((e) => e.kind === "video")).toBe(true);
  });

  it("sorts by size descending", async () => {
    const view = await observatoryApi.folder("Archive/Phone dump", { sort: "size" });
    expect(view.entries[0]!.size).toBeGreaterThanOrEqual(view.entries[1]!.size);
  });

  it("groups a search for rain by kind", async () => {
    const res = await observatoryApi.search("rain");
    expect(res.video.length).toBeGreaterThan(0);
    expect(res.image.length).toBeGreaterThan(0);
    expect(res.audio.length).toBeGreaterThan(0);
    for (const e of [...res.video, ...res.image, ...res.audio]) {
      expect(e.name.toLowerCase()).toContain("rain");
    }
    expect(res.video.every((e) => e.kind === "video")).toBe(true);
  });

  it("reflects setFavorite in favorites()", async () => {
    const path = "Travel/Iceland/black-sand-beach.jpg";
    await observatoryApi.setFavorite(path, true);
    expect((await observatoryApi.favorites()).map((e) => e.relPath)).toContain(path);
    await observatoryApi.setFavorite(path, false);
    expect((await observatoryApi.favorites()).map((e) => e.relPath)).not.toContain(path);
  });

  it("sets and clears a folder alias", async () => {
    await observatoryApi.setAlias("Travel", "Trips");
    expect((await observatoryApi.folder("Travel")).folder.alias).toBe("Trips");
    await observatoryApi.setAlias("Travel", null);
    expect((await observatoryApi.folder("Travel")).folder.alias).toBeNull();
  });

  it("sets and clears a folder cover", async () => {
    const cover = "Travel/Iceland/black-sand-beach.jpg";
    await observatoryApi.setCover("Travel/Iceland", cover);
    const picked = (await observatoryApi.folder("Travel/Iceland")).folder;
    expect(picked).toMatchObject({ cover, coverPicked: true });
    await observatoryApi.setCover("Travel/Iceland", null);
    // Back to automatic: the newest photo or video inside, which is some other file.
    const auto = (await observatoryApi.folder("Travel/Iceland")).folder;
    expect(auto.coverPicked).toBe(false);
    expect(auto.cover).not.toBeNull();
    expect(auto.cover).not.toBe(cover);
  });

  it("keeps a missing file's favorite flag", async () => {
    const favs = await observatoryApi.favorites();
    const gone = favs.find((e) => e.missing);
    expect(gone).toBeDefined();
    expect(gone!.favorite).toBe(true);
  });

  it("lists one fixture root and treats any root id as that root", async () => {
    const roots = await observatoryApi.roots();
    expect(roots).toHaveLength(1);
    expect(roots[0]).toMatchObject({ id: 1, position: 0, scanActive: false });
    const a = await observatoryApi.folder("Travel");
    const b = await observatoryApi.folder("Travel", {}, 7);
    expect(b).toEqual(a);
    expect(await observatoryApi.favorites(7)).toEqual(await observatoryApi.favorites());
    expect((await observatoryApi.search("rain", 7)).audio.length).toBeGreaterThan(0);
  });

  it("returns 1024 peaks for audio", async () => {
    const peaks = await observatoryApi.peaks("Audio/Field recordings/rain on tin roof.flac");
    expect(peaks).toHaveLength(1024);
    expect(Math.max(...peaks)).toBeLessThanOrEqual(255);
  });

  it("is deterministic and has odd names and extreme aspects", async () => {
    const a = await observatoryApi.folder("Odd names");
    const b = await observatoryApi.folder("Odd names");
    expect(a.entries).toEqual(b.entries);
    expect(a.entries.some((e) => /\P{ASCII}/u.test(e.name))).toBe(true);
    expect(a.entries.some((e) => e.name.length > 120)).toBe(true);
    const ratios = a.entries.filter((e) => e.width && e.height).map((e) => e.width! / e.height!);
    expect(Math.max(...ratios)).toBeGreaterThan(3);
    expect(a.entries.some((e) => e.orientation === 6 || e.orientation === 8)).toBe(true);
  });
});
