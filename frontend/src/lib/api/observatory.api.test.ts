import { afterEach, describe, expect, it, vi } from "vitest";
import { fileUrl, thumbnailUrl } from "@/lib/observatoryMedia";
import { httpStatus } from "./client";
import { observatoryApi, PeaksPending } from "./observatory";

vi.mock("@/lib/videoSupport", () => ({ playsHev1: () => false }));

afterEach(() => vi.unstubAllGlobals());

function respond(body: BodyInit | null, init: ResponseInit = { status: 200 }) {
  const spy = vi.fn(async () => new Response(body, init));
  vi.stubGlobal("fetch", spy);
  return spy;
}

const json = (value: unknown, status = 200) =>
  respond(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });

function sent(spy: ReturnType<typeof vi.fn>) {
  const [url, init] = spy.mock.calls[0] as unknown as [string, RequestInit | undefined];
  return {
    url,
    method: init?.method ?? "GET",
    body: init?.body ? JSON.parse(String(init.body)) : undefined,
  };
}

describe("observatoryApi requests", () => {
  it("reads what you chose in one library", async () => {
    const spy = json({ favorites: [], aliases: [], covers: [] });
    await observatoryApi.data(5);
    expect(sent(spy)).toMatchObject({ url: "/api/observatory/data?library=5", method: "GET" });
  });

  it("reads the colour of a folder's cover", async () => {
    const spy = json({ color: "#aabbcc" });
    expect(await observatoryApi.coverColor("a b", "a b/x.jpg", 3)).toEqual({ color: "#aabbcc" });
    expect(sent(spy).url).toBe(
      "/api/observatory/cover-color?library=3&folder=a%20b&path=a%20b%2Fx.jpg",
    );
  });

  it("clears the cache", async () => {
    const spy = json({ removed: 2 });
    expect(await observatoryApi.clearCache()).toEqual({ removed: 2 });
    expect(sent(spy)).toMatchObject({ url: "/api/observatory/cache/clear", method: "POST" });
  });

  it("puts favorites, aliases and covers with the library in the body", async () => {
    let spy = json({ relPath: "a/b.jpg", favorite: true });
    expect(await observatoryApi.setFavorite("a/b.jpg", true, 1)).toEqual({
      relPath: "a/b.jpg",
      favorite: true,
    });
    expect(sent(spy)).toEqual({
      url: "/api/observatory/favorites",
      method: "PUT",
      body: { path: "a/b.jpg", on: true, library: 1 },
    });

    spy = json({ relPath: "a/b.jpg", favorite: false });
    await observatoryApi.setFavorite("a/b.jpg", false, 6);
    expect(sent(spy).body).toEqual({ path: "a/b.jpg", on: false, library: 6 });

    spy = json({ relPath: "a" });
    await observatoryApi.setAlias("a", "Trips", 6);
    expect(sent(spy)).toEqual({
      url: "/api/observatory/aliases",
      method: "PUT",
      body: { folder: "a", name: "Trips", library: 6 },
    });

    spy = json({ relPath: "a" });
    await observatoryApi.setCover("a", null, 6);
    expect(sent(spy)).toEqual({
      url: "/api/observatory/covers",
      method: "PUT",
      body: { folder: "a", path: null, library: 6 },
    });
  });

  it("starts and polls the stream prep with the root", async () => {
    let spy = json({ status: "ready" });
    await observatoryApi.streamPrepare("v.mkv", 2);
    expect(sent(spy)).toEqual({
      url: "/api/observatory/stream/prepare",
      method: "POST",
      body: { path: "v.mkv", library: 2, playsHev1: false },
    });
    spy = json({ status: "running" });
    await observatoryApi.streamStatus("v.mkv", 2);
    expect(sent(spy).url).toBe(
      "/api/observatory/stream/prepare-status?path=v.mkv&library=2&playsHev1=false",
    );
  });

  it("turns an error response into the shared '<status>: <body>' error", async () => {
    respond('{"detail":"No folder chosen yet"}', { status: 400 });
    const err = await observatoryApi.data(1).catch((e: unknown) => e);
    expect((err as Error).message).toBe('400: {"detail":"No folder chosen yet"}');
    expect(httpStatus(err)).toBe(400);
  });
});

describe("observatoryApi.peaks", () => {
  it("turns the raw bytes into numbers", async () => {
    const spy = respond(new Uint8Array([0, 7, 255, 128]));
    expect(await observatoryApi.peaks("a b.flac", 2)).toEqual([0, 7, 255, 128]);
    expect(sent(spy).url).toBe("/api/observatory/peaks?path=a%20b.flac&library=2");
  });

  it("throws PeaksPending with the server's wait on a 202", async () => {
    respond('{"status":"computing"}', { status: 202, headers: { "Retry-After": "3" } });
    const err = await observatoryApi.peaks("a.flac", 1).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(PeaksPending);
    expect((err as PeaksPending).retryAfter).toBe(3);
  });

  it("defaults the wait to 2 seconds when the header is missing", async () => {
    respond("{}", { status: 202 });
    const err = await observatoryApi.peaks("a.flac", 1).catch((e: unknown) => e);
    expect((err as PeaksPending).retryAfter).toBe(2);
  });

  it("returns a flat array for a failed decode", async () => {
    respond(new Uint8Array([9, 9, 9]), { status: 200, headers: { "X-Peaks-Failed": "1" } });
    const peaks = await observatoryApi.peaks("a.flac", 1);
    expect(peaks).toHaveLength(1024);
    expect(new Set(peaks)).toEqual(new Set([0]));
  });

  it("propagates a 404 as the shared error", async () => {
    respond('{"detail":"File not found"}', { status: 404 });
    const err = await observatoryApi.peaks("gone.flac", 1).catch((e: unknown) => e);
    expect(httpStatus(err)).toBe(404);
  });
});

describe("media URLs", () => {
  it("builds the file URL with its library", () => {
    expect(fileUrl("a b/ü.jpg", 1)).toBe(
      `/api/observatory/file?path=${encodeURIComponent("a b/ü.jpg")}&library=1`,
    );
    expect(fileUrl("a.jpg", 3)).toBe("/api/observatory/file?path=a.jpg&library=3");
  });

  it("builds the thumbnail URL with its size", () => {
    expect(thumbnailUrl("a.jpg", 480, 2)).toBe(
      "/api/observatory/thumbnail?path=a.jpg&size=480&library=2",
    );
    expect(thumbnailUrl("a#b.jpg", 960, 1)).toBe(
      "/api/observatory/thumbnail?path=a%23b.jpg&size=960&library=1",
    );
  });
});
