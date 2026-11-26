import { afterEach, describe, expect, it, vi } from "vitest";
import { fileUrl, thumbnailUrl } from "@/lib/observatoryMedia";
import { httpStatus } from "./client";
import { observatoryApi, PeaksPending } from "./observatory";

afterEach(() => vi.unstubAllGlobals());

/** Stubs `fetch` with one canned response and returns the spy. */
function respond(body: BodyInit | null, init: ResponseInit = { status: 200 }) {
  const spy = vi.fn(async () => new Response(body, init));
  vi.stubGlobal("fetch", spy);
  return spy;
}

const json = (value: unknown, status = 200) =>
  respond(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });

/** The URL, method and parsed body of the first call. */
function sent(spy: ReturnType<typeof vi.fn>) {
  const [url, init] = spy.mock.calls[0] as unknown as [string, RequestInit | undefined];
  return {
    url,
    method: init?.method ?? "GET",
    body: init?.body ? JSON.parse(String(init.body)) : undefined,
  };
}

describe("observatoryApi requests", () => {
  it("reads and sets the root", async () => {
    let spy = json({ root: "/m", lastScanAt: null, lastScanStatus: null, scanActive: false });
    await observatoryApi.root();
    expect(sent(spy)).toMatchObject({ url: "/api/observatory/root", method: "GET" });

    spy = json({ root: "/m", jobId: 3 });
    await observatoryApi.setRoot("/m");
    expect(sent(spy)).toEqual({
      url: "/api/observatory/root",
      method: "PUT",
      body: { path: "/m", confirm: false },
    });

    spy = json({ root: "/n", jobId: 4 });
    await observatoryApi.setRoot("/n", true);
    expect(sent(spy).body).toEqual({ path: "/n", confirm: true });
  });

  it("lists roots and starts a scan, mapping rootId to ?root=", async () => {
    let spy = json([]);
    await observatoryApi.roots();
    expect(sent(spy).url).toBe("/api/observatory/roots");

    spy = json({ jobId: 1 });
    expect(await observatoryApi.scan()).toEqual({ jobId: 1 });
    expect(sent(spy)).toMatchObject({ url: "/api/observatory/scan", method: "POST" });

    spy = json({ jobId: 2 });
    await observatoryApi.scan(5);
    expect(sent(spy)).toMatchObject({ url: "/api/observatory/scan?root=5", method: "POST" });
  });

  it("builds the folder query: encoded path, options, root only when given", async () => {
    let spy = json({});
    await observatoryApi.folder("Travel/日本 & co");
    expect(sent(spy).url).toBe(
      `/api/observatory/folder?path=${encodeURIComponent("Travel/日本 & co")}`,
    );

    spy = json({});
    await observatoryApi.folder("", { kind: "video", sort: "size" }, 2);
    expect(sent(spy).url).toBe("/api/observatory/folder?path=&kind=video&sort=size&root=2");
    spy = json({});
    await observatoryApi.folder("a", { sort: "bitrate", dir: "asc" });
    expect(sent(spy).url).toBe("/api/observatory/folder?path=a&sort=bitrate&dir=asc");
  });

  it("searches, with the root when given", async () => {
    let spy = json({});
    await observatoryApi.search("café déjà");
    expect(sent(spy).url).toBe(`/api/observatory/search?q=${encodeURIComponent("café déjà")}`);
    spy = json({});
    await observatoryApi.search("x", 4);
    expect(sent(spy).url).toBe("/api/observatory/search?q=x&root=4");
  });

  it("reads favorites and the folders that hold them", async () => {
    let spy = json([]);
    await observatoryApi.favorites();
    expect(sent(spy).url).toBe("/api/observatory/favorites");
    spy = json([]);
    await observatoryApi.favorites(3);
    expect(sent(spy).url).toBe("/api/observatory/favorites?root=3");
    spy = json([]);
    await observatoryApi.favoriteFolders(3);
    expect(sent(spy).url).toBe("/api/observatory/favorites/folders?root=3");
  });

  it("puts favorites, aliases and covers with the root in the body", async () => {
    let spy = json({ relPath: "a/b.jpg", favorite: true });
    expect(await observatoryApi.setFavorite("a/b.jpg", true)).toEqual({
      relPath: "a/b.jpg",
      favorite: true,
    });
    expect(sent(spy)).toEqual({
      url: "/api/observatory/favorites",
      method: "PUT",
      body: { path: "a/b.jpg", on: true, root: null },
    });

    spy = json({ relPath: "a/b.jpg", favorite: false });
    await observatoryApi.setFavorite("a/b.jpg", false, 6);
    expect(sent(spy).body).toEqual({ path: "a/b.jpg", on: false, root: 6 });

    spy = json({ relPath: "a" });
    await observatoryApi.setAlias("a", "Trips", 6);
    expect(sent(spy)).toEqual({
      url: "/api/observatory/aliases",
      method: "PUT",
      body: { folder: "a", name: "Trips", root: 6 },
    });

    spy = json({ relPath: "a" });
    await observatoryApi.setCover("a", null);
    expect(sent(spy)).toEqual({
      url: "/api/observatory/covers",
      method: "PUT",
      body: { folder: "a", path: null, root: null },
    });
  });

  it("starts and polls the stream prep with the root", async () => {
    let spy = json({ status: "ready" });
    await observatoryApi.streamPrepare("v.mkv", 2);
    expect(sent(spy)).toEqual({
      url: "/api/observatory/stream/prepare",
      method: "POST",
      body: { path: "v.mkv", root: 2 },
    });
    spy = json({ status: "running" });
    await observatoryApi.streamStatus("v.mkv", 2);
    expect(sent(spy).url).toBe("/api/observatory/stream/prepare-status?path=v.mkv&root=2");
    spy = json({ status: "running" });
    await observatoryApi.streamStatus("v.mkv");
    expect(sent(spy).url).toBe("/api/observatory/stream/prepare-status?path=v.mkv");
  });

  it("turns an error response into the shared '<status>: <body>' error", async () => {
    respond('{"detail":"No folder chosen yet"}', { status: 400 });
    const err = await observatoryApi.scan().catch((e: unknown) => e);
    expect((err as Error).message).toBe('400: {"detail":"No folder chosen yet"}');
    expect(httpStatus(err)).toBe(400);
  });
});

describe("observatoryApi.peaks", () => {
  it("turns the raw bytes into numbers", async () => {
    const spy = respond(new Uint8Array([0, 7, 255, 128]));
    expect(await observatoryApi.peaks("a b.flac", 2)).toEqual([0, 7, 255, 128]);
    expect(sent(spy).url).toBe("/api/observatory/peaks?path=a%20b.flac&root=2");
  });

  it("throws PeaksPending with the server's wait on a 202", async () => {
    respond('{"status":"computing"}', { status: 202, headers: { "Retry-After": "3" } });
    const err = await observatoryApi.peaks("a.flac").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(PeaksPending);
    expect((err as PeaksPending).retryAfter).toBe(3);
  });

  it("defaults the wait to 2 seconds when the header is missing", async () => {
    respond("{}", { status: 202 });
    const err = await observatoryApi.peaks("a.flac").catch((e: unknown) => e);
    expect((err as PeaksPending).retryAfter).toBe(2);
  });

  it("returns a flat array for a failed decode", async () => {
    respond(new Uint8Array([9, 9, 9]), { status: 200, headers: { "X-Peaks-Failed": "1" } });
    const peaks = await observatoryApi.peaks("a.flac");
    expect(peaks).toHaveLength(1024);
    expect(new Set(peaks)).toEqual(new Set([0]));
  });

  it("propagates a 404 as the shared error", async () => {
    respond('{"detail":"File not found"}', { status: 404 });
    const err = await observatoryApi.peaks("gone.flac").catch((e: unknown) => e);
    expect(httpStatus(err)).toBe(404);
  });
});

describe("media URLs", () => {
  it("builds the file URL, adding root only when given", () => {
    expect(fileUrl("a b/ü.jpg")).toBe(
      `/api/observatory/file?path=${encodeURIComponent("a b/ü.jpg")}`,
    );
    expect(fileUrl("a.jpg", 3)).toBe("/api/observatory/file?path=a.jpg&root=3");
  });

  it("builds the thumbnail URL with its size", () => {
    expect(thumbnailUrl("a.jpg", 480)).toBe("/api/observatory/thumbnail?path=a.jpg&size=480");
    expect(thumbnailUrl("a#b.jpg", 960, 1)).toBe(
      "/api/observatory/thumbnail?path=a%23b.jpg&size=960&root=1",
    );
  });
});
