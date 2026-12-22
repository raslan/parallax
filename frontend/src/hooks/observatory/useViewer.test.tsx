// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { renderHook, act, cleanup } from "@testing-library/react";
import { MemoryRouter, useLocation, useNavigationType } from "react-router";
import type { ReactNode } from "react";
import type { ObsEntry } from "@/types/observatory";
import { useViewer } from "./useViewer";

const mk = (relPath: string): ObsEntry => ({
  relPath,
  name: relPath,
  kind: "image",
  size: 1,
  mtime: 1,
  width: 1,
  height: 1,
  duration: null,
  orientation: null,
  takenAt: null,
  missing: false,
  favorite: false,
});
const entries = [mk("a.jpg"), mk("b.jpg"), mk("c.jpg")];

afterEach(cleanup);

function setup(url: string) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <MemoryRouter initialEntries={[url]}>{children}</MemoryRouter>
  );
  return renderHook(
    () => ({ v: useViewer(entries), loc: useLocation(), type: useNavigationType() }),
    { wrapper },
  );
}

describe("useViewer", () => {
  it("derives the open index from ?open=", () => {
    expect(setup("/?open=b.jpg").result.current.v.index).toBe(1);
  });

  it("is closed when ?open= is absent or not in the list", () => {
    expect(setup("/").result.current.v.index).toBeNull();
    expect(setup("/?open=zzz").result.current.v.index).toBeNull();
  });

  it("open, step and close write the URL and keep other params", () => {
    const { result } = setup("/?path=x");
    act(() => result.current.v.open(mk("a.jpg")));
    expect(result.current.loc.search).toContain("open=a.jpg");
    expect(result.current.loc.search).toContain("path=x");
    act(() => result.current.v.step(1));
    expect(result.current.v.index).toBe(1);
    act(() => result.current.v.step(5));
    expect(result.current.v.index).toBe(1);
    act(() => result.current.v.close());
    expect(result.current.loc.search).toBe("?path=x");
  });

  it("closing a viewer this page opened steps back, leaving no duplicate history entry", () => {
    const { result } = setup("/?path=x");
    act(() => result.current.v.open(mk("a.jpg")));
    act(() => result.current.v.step(1));
    act(() => result.current.v.close());
    expect(result.current.type).toBe("POP");
    expect(result.current.loc.search).toBe("?path=x");
  });

  it("closing a viewer that came from a link (no entry of ours) replaces instead", () => {
    const { result } = setup("/?path=x&open=b.jpg");
    act(() => result.current.v.close());
    expect(result.current.type).toBe("REPLACE");
    expect(result.current.loc.search).toBe("?path=x");
  });

  it("keeps the order it opened with: fresh objects, gone files out, new ones last", () => {
    const wrapper = ({ children }: { children: ReactNode }) => (
      <MemoryRouter initialEntries={["/?open=b.jpg"]}>{children}</MemoryRouter>
    );
    const { result, rerender } = renderHook(({ list }) => useViewer(list), {
      wrapper,
      initialProps: { list: entries },
    });
    const starred = { ...mk("c.jpg"), favorite: true };
    rerender({ list: [mk("d.jpg"), starred, mk("b.jpg")] });
    expect(result.current.entries.map((e) => e.relPath)).toEqual(["b.jpg", "c.jpg", "d.jpg"]);
    expect(result.current.entries[1]).toBe(starred);
    expect(result.current.index).toBe(0);
    act(() => result.current.close());
    expect(result.current.entries.map((e) => e.relPath)).toEqual(["d.jpg", "c.jpg", "b.jpg"]);
  });

  describe("Feed", () => {
    it("openFeed opens in Feed and marks the entry as ours", () => {
      const { result } = setup("/?path=x");
      act(() => result.current.v.openFeed(mk("b.jpg")));
      expect(result.current.loc.search).toContain("open=b.jpg");
      expect(result.current.loc.search).toContain("path=x");
      expect(result.current.v.feed).toBe(true);
      expect(result.current.loc.state).toEqual({ obViewer: true, obFeed: true });
      expect(result.current.type).toBe("PUSH");
    });

    it("open is the regular viewer, not Feed", () => {
      const { result } = setup("/");
      act(() => result.current.v.open(mk("a.jpg")));
      expect(result.current.v.feed).toBe(false);
      expect(result.current.loc.state).toEqual({ obViewer: true });
    });

    it("stepping in Feed stays in Feed and replaces the entry", () => {
      const { result } = setup("/");
      act(() => result.current.v.openFeed(mk("a.jpg")));
      act(() => result.current.v.step(1));
      expect(result.current.v.index).toBe(1);
      expect(result.current.v.feed).toBe(true);
      expect(result.current.loc.state).toEqual({ obViewer: true, obFeed: true });
      expect(result.current.type).toBe("REPLACE");
    });

    it("setFeed(false) leaves Feed but keeps the marker, by replace", () => {
      const { result } = setup("/");
      act(() => result.current.v.openFeed(mk("b.jpg")));
      act(() => result.current.v.setFeed(false));
      expect(result.current.v.feed).toBe(false);
      expect(result.current.v.index).toBe(1);
      expect(result.current.loc.state).toEqual({ obViewer: true });
      expect(result.current.type).toBe("REPLACE");
    });

    it("setFeed(true) on a regular viewer enters Feed on the same file, by replace", () => {
      const { result } = setup("/");
      act(() => result.current.v.open(mk("b.jpg")));
      act(() => result.current.v.setFeed(true));
      expect(result.current.v.feed).toBe(true);
      expect(result.current.v.index).toBe(1);
      expect(result.current.loc.state).toEqual({ obViewer: true, obFeed: true });
      expect(result.current.type).toBe("REPLACE");
    });

    it("on a viewer that came from a link, Feed adds no marker and closing still replaces", () => {
      const { result } = setup("/?open=a.jpg");
      act(() => result.current.v.setFeed(true));
      expect(result.current.v.feed).toBe(true);
      expect(result.current.loc.state).toEqual({ obFeed: true });
      act(() => result.current.v.close());
      expect(result.current.type).toBe("REPLACE");
      expect(result.current.loc.search).toBe("");
    });
  });
});
