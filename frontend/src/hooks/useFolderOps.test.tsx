// @vitest-environment jsdom
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import type { FolderNodeInfo } from "@/types/organize";

vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  folderOpsApi: { listFolders: vi.fn(), mergePreview: vi.fn() },
}));

import { folderOpsApi } from "@/lib/api";
import { useFolderOps } from "./useFolderOps";

const folder = (path: string) =>
  ({ path, name: path.slice(path.lastIndexOf("/") + 1) }) as FolderNodeInfo;

function hook() {
  const client = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <MemoryRouter>{children}</MemoryRouter>
    </QueryClientProvider>
  );
  return renderHook(() => useFolderOps({ id: 1, name: "Recordings" }), { wrapper }).result;
}

beforeEach(() => {
  vi.mocked(folderOpsApi.listFolders).mockResolvedValue({
    folders: ["Cafe\u0301", "Cafe\u0301/a", "Notes", "Talks", "Talks 2", "Talks/2024"],
  });
  vi.mocked(folderOpsApi.mergePreview).mockResolvedValue({ files: 1, renamed: 0, copies: false });
});

describe("merging a folder", () => {
  it("blocks the folder itself and what is inside it, not one sharing its prefix", async () => {
    const result = hook();
    act(() => result.current.onMerge(folder("Talks")));
    await waitFor(() => expect(result.current.mergeProps.folders).toHaveLength(6));
    const { blocked } = result.current.mergeProps;
    expect(blocked("Talks")).toBe("This is the folder being merged");
    expect(blocked("Talks/2024")).toBe("Inside the folder being merged");
    expect(blocked("Talks 2")).toBeUndefined();
    expect(blocked("")).toBeUndefined();
  });

  it("knows the folder however its accents are stored", async () => {
    const result = hook();
    act(() => result.current.onMerge(folder("Caf\u00e9")));
    await waitFor(() => expect(result.current.mergeProps.folders).toBeDefined());
    expect(result.current.mergeProps.blocked("Cafe\u0301")).toBeTruthy();
    expect(result.current.mergeProps.blocked("Cafe\u0301/a")).toBeTruthy();
  });

  it("chooses the real folder for a name typed in another case", async () => {
    const result = hook();
    act(() => result.current.onRename(folder("Notes")));
    act(() => result.current.renameProps.onConflict?.("talks"));
    await waitFor(() => expect(result.current.mergeProps.dest).toBe("Talks"));
  });
});
