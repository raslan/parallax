// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { toast } from "sonner";

const confirm = vi.fn();
vi.mock("@/hooks/useConfirm", () => ({ useConfirm: () => confirm }));

import { movePerLibrary, useMoveToOriginals } from "./useMoveToOriginals";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  confirm.mockReset();
});

const items = [
  { id: 1, size: 10, library_id: 5 },
  { id: 2, size: 20, library_id: 5 },
  { id: 3, size: 30, library_id: 6 },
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
