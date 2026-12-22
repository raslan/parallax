// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { toast } from "sonner";

const confirm = vi.fn();
vi.mock("@/hooks/useConfirm", () => ({ useConfirm: () => confirm }));
const match = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api", () => ({ observatoryApi: { matchFavorites: match } }));

import { movePerLibrary, useMoveToOriginals } from "./useMoveToOriginals";

const WARNING = "Some of the files staged for deletion are favorites in Observatory";

beforeEach(() => {
  match.mockResolvedValue({ favorites: [] });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  confirm.mockReset();
  match.mockReset();
});

const items = [
  { id: 1, size: 10, library_id: 5, path: "/m/a" },
  { id: 2, size: 20, library_id: 5, path: "/m/b" },
  { id: 3, size: 30, library_id: 6, path: "/m/c" },
];

function setup(move: () => Promise<unknown>) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
  );
  return renderHook(
    () => useMoveToOriginals(items, { kind: "video", noun: "file", move, refresh: [] }),
    { wrapper },
  );
}

describe("useMoveToOriginals", () => {
  it("shows the reason when the move fails and keeps the picks", async () => {
    confirm.mockResolvedValue(true);
    const error = vi.spyOn(toast, "error").mockImplementation(() => "");
    const { result } = setup(() => Promise.reject(new Error("read-only folder")));
    let moved = true;
    await act(async () => {
      moved = await result.current.deleteFiles(new Set([1]));
    });
    expect(moved).toBe(false);
    expect(error).toHaveBeenCalledTimes(1);
    expect(String(error.mock.calls[0]?.[0])).toContain("read-only folder");
  });

  it("moves nothing when the confirmation is declined", async () => {
    confirm.mockResolvedValue(false);
    const move = vi.fn().mockResolvedValue(undefined);
    const { result } = setup(move);
    let moved = true;
    await act(async () => {
      moved = await result.current.deleteFiles(new Set([1]));
    });
    expect(moved).toBe(false);
    expect(move).not.toHaveBeenCalled();
  });

  it("reports success once the files are moved", async () => {
    confirm.mockResolvedValue(true);
    const { result } = setup(() => Promise.resolve());
    let moved = false;
    await act(async () => {
      moved = await result.current.deleteFiles(new Set([1]));
    });
    expect(moved).toBe(true);
  });
});

describe("useMoveToOriginals favorites", () => {
  const ask = async (picked: number[]) => {
    confirm.mockResolvedValue(false);
    const move = vi.fn().mockResolvedValue(undefined);
    const { result } = setup(move);
    await act(async () => {
      await result.current.deleteFiles(new Set(picked));
    });
    expect(move).not.toHaveBeenCalled();
    return confirm.mock.calls[0]?.[0] as { description: string };
  };

  it("warns when a picked file is a favorite, reading only the picked paths", async () => {
    match.mockResolvedValue({ favorites: ["/m/b"] });
    expect((await ask([1, 2])).description).toContain(WARNING);
    expect(match).toHaveBeenCalledWith(["/m/a", "/m/b"]);
  });

  it("does not warn when none is", async () => {
    expect((await ask([1, 2])).description).not.toContain(WARNING);
  });

  it("neither asks nor moves when favorites cannot be read", async () => {
    match.mockRejectedValue(new Error("offline"));
    const error = vi.spyOn(toast, "error").mockImplementation(() => "");
    const move = vi.fn().mockResolvedValue(undefined);
    const { result } = setup(move);
    await act(async () => {
      expect(await result.current.deleteFiles(new Set([1]))).toBe(false);
    });
    expect(confirm).not.toHaveBeenCalled();
    expect(move).not.toHaveBeenCalled();
    expect(String(error.mock.calls[0]?.[0])).toContain("offline");
  });

  it("asks once for a double click, until the move settles", async () => {
    confirm.mockResolvedValue(true);
    let done: () => void = () => {};
    const move = vi.fn(() => new Promise<void>((r) => (done = r)));
    const { result } = setup(move);
    let first: Promise<boolean>;
    await act(async () => {
      first = result.current.deleteFiles(new Set([1]));
      expect(await result.current.deleteFiles(new Set([1]))).toBe(false);
    });
    await act(async () => {
      expect(await result.current.deleteFiles(new Set([1]))).toBe(false);
    });
    expect(confirm).toHaveBeenCalledTimes(1);
    await act(async () => {
      done();
      await first;
    });
    await act(async () => {
      void result.current.deleteFiles(new Set([1]));
    });
    expect(confirm).toHaveBeenCalledTimes(2);
  });

  it("moves only listed files, so an unlisted pick is never taken unchecked", async () => {
    confirm.mockResolvedValue(true);
    const move = vi.fn().mockResolvedValue(undefined);
    const { result } = setup(move);
    await act(async () => {
      await result.current.deleteFiles(new Set([1, 99]));
    });
    expect([...(move.mock.calls[0]![0] as Set<number>)]).toEqual([1]);
  });
});

describe("movePerLibrary", () => {
  it("moves each library's picks with its own call", async () => {
    const move = vi.fn().mockResolvedValue(undefined);
    const drop = vi.fn();
    await movePerLibrary(items, new Set([1, 3]), move, drop);
    expect(move.mock.calls).toEqual([
      [5, [1]],
      [6, [3]],
    ]);
    expect(drop).toHaveBeenCalledTimes(2);
  });
});
