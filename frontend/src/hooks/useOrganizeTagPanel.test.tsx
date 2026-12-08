// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OrganizeFile, OrganizeTagInfo } from "@/types/organize";

const getOrganizeTags = vi.fn();
vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    api: { getOrganizeTags: (p: string[], full?: boolean) => getOrganizeTags(p, full) },
  };
});

import { useOrganizeTagPanel } from "./useOrganizeTagPanel";

const file = (name: string): OrganizeFile => ({
  name,
  path: `/r/${name}`,
  kind: "audio",
  size: 1,
  mtime: 0,
});
const capped = (title: string): OrganizeTagInfo => ({
  fields: { title },
  raw: {},
  streams: [],
  truncated: false,
});

function wrapperFor() {
  const client = new QueryClient();
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
}

beforeEach(() => {
  getOrganizeTags.mockReset();
});
afterEach(cleanup);

describe("useOrganizeTagPanel", () => {
  it("one file waits for its full tags instead of showing the batch value with an empty tag list", async () => {
    const only = [file("a.mp3")];
    getOrganizeTags.mockImplementation(async () => ({
      tags: { "/r/a.mp3": { ...capped("T"), raw: { title: "T" }, streams: ["audio mp3"] } },
    }));
    const listTags = { "/r/a.mp3": capped("T") };
    const { result } = renderHook(
      () =>
        useOrganizeTagPanel({
          folderPath: "/r",
          files: only,
          tags: listTags,
          enabled: true,
        }),
      { wrapper: wrapperFor() },
    );
    expect(result.current.infos["/r/a.mp3"]).toBeUndefined();
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.infos["/r/a.mp3"]?.raw).toEqual({ title: "T" }));
    expect(result.current.loading).toBe(false);
  });

  it("several files use the list's tags and read only the rest", async () => {
    const two = [file("a.mp3"), file("b.mp3")];
    const listTags = { "/r/a.mp3": capped("listed") };
    getOrganizeTags.mockImplementation(async (paths: string[]) => ({
      tags: Object.fromEntries(paths.map((p) => [p, capped("read")])),
    }));
    const { result } = renderHook(
      () =>
        useOrganizeTagPanel({
          folderPath: "/r",
          files: two,
          tags: listTags,
          enabled: true,
        }),
      { wrapper: wrapperFor() },
    );
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.infos["/r/a.mp3"]?.fields.title).toBe("listed");
    expect(result.current.infos["/r/b.mp3"]?.fields.title).toBe("read");
    expect(getOrganizeTags.mock.calls.flatMap(([p]) => p)).toEqual(["/r/b.mp3"]);
  });

  it("forget re-reads a single file's full tags and a selected file the list did not have", async () => {
    const only = [file("a.mp3")];
    let title = "T1";
    getOrganizeTags.mockImplementation(async () => ({
      tags: { "/r/a.mp3": { ...capped(title), raw: { title }, streams: ["audio mp3"] } },
    }));
    const listTags = { "/r/a.mp3": capped("T1") };
    const { result } = renderHook(
      () => useOrganizeTagPanel({ folderPath: "/r", files: only, tags: listTags, enabled: true }),
      { wrapper: wrapperFor() },
    );
    await waitFor(() => expect(result.current.infos["/r/a.mp3"]?.fields.title).toBe("T1"));
    title = "T2";
    act(() => result.current.forget(["/r/a.mp3"]));
    await waitFor(() => expect(result.current.infos["/r/a.mp3"]?.fields.title).toBe("T2"));
  });
});
