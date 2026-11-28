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
});
