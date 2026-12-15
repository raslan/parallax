// @vitest-environment jsdom
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { Scope } from "@/lib/libraryScope";
import { useScanMissing } from "./useScanMissing";

vi.mock("@/lib/api", async (importActual) => ({
  ...(await importActual<typeof import("@/lib/api")>()),
  api: { triggerPhashScan: vi.fn(), getJob: vi.fn() },
}));
const trigger = vi.mocked(api.triggerPhashScan);

afterEach(() => {
  cleanup();
  trigger.mockReset();
});

async function scanWith(scope: Scope, folder: string) {
  trigger.mockResolvedValue({ job_id: 1, message: "" });
  vi.mocked(api.getJob).mockResolvedValue({ id: 1, status: "completed" } as never);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
  );
  const { result } = renderHook(
    () =>
      useScanMissing(
        [
          { kind: "audio", id: 9 },
          { kind: "video", id: 4 },
        ],
        folder,
        scope,
      ),
    { wrapper },
  );
  await act(() => result.current.scan());
}

describe("useScanMissing", () => {
  it("scans the whole video library for the All scope, whatever folder is open", async () => {
    await scanWith("all", "Clips");
    expect(trigger).toHaveBeenCalledWith(4, {});
  });

  it("scans only the open folder for Folder, including the library root", async () => {
    await scanWith("folder", "Clips");
    expect(trigger).toHaveBeenCalledWith(4, { folder: "Clips", recurse: false });
    await scanWith("folder", "");
    expect(trigger).toHaveBeenLastCalledWith(4, { folder: "", recurse: false });
  });

  it("scans the folder and everything below it for Recurse", async () => {
    await scanWith("recurse", "Clips");
    expect(trigger).toHaveBeenCalledWith(4, { folder: "Clips", recurse: true });
  });

  it("does nothing when the folder has no video library", async () => {
    const { result } = renderHook(() => useScanMissing([{ kind: "audio", id: 9 }], "", "all"), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
      ),
    });
    await act(() => result.current.scan());
    expect(trigger).not.toHaveBeenCalled();
  });
});
