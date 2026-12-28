import { afterEach, describe, expect, it, vi } from "vitest";
import { filesystemApi } from "./filesystem";

afterEach(() => vi.unstubAllGlobals());

function answer(...chunks: string[]) {
  const bytes = new TextEncoder();
  const body = new ReadableStream({
    start(c) {
      for (const chunk of chunks) c.enqueue(bytes.encode(chunk));
      c.close();
    },
  });
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(body)));
}

async function read() {
  const got: string[] = [];
  const signal = new AbortController().signal;
  await filesystemApi.fsFolders("/m", true, (paths) => got.push(...paths), signal);
  return got;
}

describe("fsFolders", () => {
  it("reads lines however they are cut up", async () => {
    answer('["a","b', '"]\n["c"]\n{"do', 'ne": true}\n');
    expect(await read()).toEqual(["a", "b", "c"]);
    expect(vi.mocked(fetch).mock.calls[0]?.[0]).toBe("/api/fs/folders?path=%2Fm&scanned_only=true");
  });

  it("fails when the list breaks off", async () => {
    answer('["a"]\n');
    await expect(read()).rejects.toThrow("broke off");
  });
});
