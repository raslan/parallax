// @vitest-environment jsdom
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useLocation, useNavigate } from "react-router";
import { observatoryApi } from "@/lib/api";
import { mockObservatoryApi } from "@/test/mockObservatoryApi";
import { CurrentRootProvider } from "@/components/observatory/CurrentRootProvider";
import { useCurrentRoot } from "./useCurrentRoot";

mockObservatoryApi();

const KEY = "parallax-observatory-root";

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function setup(url: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[url]}>
        <CurrentRootProvider>{children}</CurrentRootProvider>
      </MemoryRouter>
    </QueryClientProvider>
  );
  return renderHook(() => ({ cur: useCurrentRoot(), loc: useLocation(), nav: useNavigate() }), {
    wrapper,
  });
}

const ready = (r: { current: { cur: { isLoading: boolean } } }) =>
  waitFor(() => expect(r.current.cur.isLoading).toBe(false));

describe("useCurrentRoot", () => {
  it("takes the library in the URL over the saved choice", async () => {
    localStorage.setItem(KEY, "1");
    const { result } = setup("/observatory?root=2");
    await ready(result);
    expect(result.current.cur.rootId).toBe(2);
    expect(result.current.cur.root?.name).toBe("Podcasts");
    expect(result.current.cur.notice).toBeNull();
  });

  it("uses the saved choice when the URL has none, and writes it into the URL", async () => {
    localStorage.setItem(KEY, "2");
    const { result } = setup("/observatory?path=Recipes");
    await ready(result);
    expect(result.current.cur.rootId).toBe(2);
    await waitFor(() => expect(result.current.loc.search).toBe("?path=Recipes&root=2"));
  });

  it("falls back to the first library when nothing is chosen", async () => {
    const { result } = setup("/observatory");
    await ready(result);
    expect(result.current.cur.rootId).toBe(1);
    expect(result.current.cur.roots.map((r) => r.id)).toEqual([1, 2]);
    await waitFor(() => expect(result.current.loc.search).toBe("?root=1"));
  });

  it("falls back with a notice and drops the path when the URL names a library that is gone", async () => {
    const { result } = setup("/observatory?root=9&path=Old%2Fstuff");
    await ready(result);
    expect(result.current.cur.rootId).toBe(1);
    await waitFor(() => expect(result.current.loc.search).toBe("?root=1"));
    expect(result.current.cur.notice).toBe("That library is no longer there. Showing Observatory.");
  });

  it("also drops open and focus for a stale library", async () => {
    const { result } = setup("/observatory?root=9&path=Old&open=a.jpg&focus=a.jpg");
    await ready(result);
    await waitFor(() => expect(result.current.loc.search).toBe("?root=1"));
  });

  it("rewrites the URL by replacing history, so Back does not land on the root-less URL", async () => {
    const { result } = setup("/observatory?path=Travel");
    await ready(result);
    await waitFor(() => expect(result.current.loc.search).toBe("?path=Travel&root=1"));
    expect(result.current.loc.key).not.toBe("default");
    act(() => result.current.nav(-1));
    // Nothing earlier in history: still on the rewritten URL.
    expect(result.current.loc.search).toBe("?path=Travel&root=1");
  });

  it("does the same for a removed library that was saved on this device", async () => {
    localStorage.setItem(KEY, "3");
    const { result } = setup("/observatory?path=Travel");
    await ready(result);
    await waitFor(() => expect(result.current.loc.search).toBe("?root=1"));
    expect(result.current.cur.notice).toBe("That library is no longer there. Showing Observatory.");
  });

  it("select saves the choice and opens this page type in that library without a path", async () => {
    const { result } = setup("/observatory/audio?root=1&path=Audio");
    await ready(result);
    act(() => result.current.cur.select(2));
    await waitFor(() => expect(result.current.cur.rootId).toBe(2));
    expect(localStorage.getItem(KEY)).toBe("2");
    expect(result.current.loc.pathname).toBe("/observatory/audio");
    expect(result.current.loc.search).toBe("?root=2");
  });

  it("select keeps the Folders page open when it is the page type", async () => {
    const { result } = setup("/observatory/folders?root=1&path=Travel");
    await ready(result);
    act(() => result.current.cur.select(2));
    await waitFor(() => expect(result.current.cur.rootId).toBe(2));
    expect(result.current.loc.pathname).toBe("/observatory/folders");
    expect(result.current.loc.search).toBe("?root=2");
  });

  it("select from the settings page opens the Library page", async () => {
    const { result } = setup("/observatory/settings");
    await ready(result);
    act(() => result.current.cur.select(2));
    await waitFor(() => expect(result.current.loc.pathname).toBe("/observatory"));
    expect(result.current.loc.search).toBe("?root=2");
  });

  it("leaves the settings URL without a root", async () => {
    const { result } = setup("/observatory/settings");
    await ready(result);
    expect(result.current.cur.rootId).toBe(1);
    expect(result.current.loc.search).toBe("");
  });

  it("has no current library when there are none", async () => {
    vi.spyOn(observatoryApi, "roots").mockResolvedValue([]);
    const { result } = setup("/observatory?root=1");
    await ready(result);
    expect(result.current.cur.rootId).toBeNull();
    expect(result.current.cur.root).toBeNull();
    expect(result.current.cur.roots).toEqual([]);
    expect(result.current.cur.notice).toBeNull();
    expect(result.current.loc.search).toBe("?root=1");
  });

  it("reports loading with no id until the list arrives", () => {
    const { result } = setup("/observatory?root=2");
    expect(result.current.cur.isLoading).toBe(true);
    expect(result.current.cur.rootId).toBeNull();
  });
});
