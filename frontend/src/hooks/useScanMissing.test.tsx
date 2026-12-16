// @vitest-environment jsdom
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { api, imageApi } from "@/lib/api";
import type { Scope } from "@/lib/libraryScope";
import { useScanMissing } from "./useScanMissing";

vi.mock("@/lib/api", async (importActual) => ({
  ...(await importActual<typeof import("@/lib/api")>()),
  api: { getJob: vi.fn() },
  imageApi: { scanContent: vi.fn() },
}));
const run = vi.mocked(imageApi.scanContent);
const libraries = [
  { kind: "video", id: 4 },
  { kind: "image", id: 7 },
];

afterEach(() => {
  cleanup();
  run.mockReset();
});

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
);

async function scanWith(scope: Scope, folder: string, libs = libraries) {
  run.mockResolvedValue({ job_id: 1, missing: 1 });
  vi.mocked(api.getJob).mockResolvedValue({ id: 1, status: "completed" } as never);
  const { result } = renderHook(() => useScanMissing("image-detections", libs, folder, scope), {
    wrapper,
  });
  await act(() => result.current.scan());
}

describe("useScanMissing", () => {
  it("scans the whole image library for the All scope, whatever folder is open", async () => {
    await scanWith("all", "Trips");
    expect(run).toHaveBeenCalledWith(7, {});
  });

  it("scans only the open folder for Folder, including the library root", async () => {
    await scanWith("folder", "Trips");
    expect(run).toHaveBeenCalledWith(7, { folder: "Trips", recurse: false });
    await scanWith("folder", "");
    expect(run).toHaveBeenLastCalledWith(7, { folder: "", recurse: false });
  });

  it("scans the folder and everything below it for Recurse", async () => {
    await scanWith("recurse", "Trips");
    expect(run).toHaveBeenCalledWith(7, { folder: "Trips", recurse: true });
  });

  it("does nothing when the folder has no image library", async () => {
    await scanWith("all", "", [{ kind: "video", id: 4 }]);
    expect(run).not.toHaveBeenCalled();
  });
});
