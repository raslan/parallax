// @vitest-environment jsdom
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  api: { getOrganizeFolders: vi.fn() },
}));

import { api } from "@/lib/api";
import { useOrganizeMove } from "./useOrganizeMove";

it("never shows the folders of an earlier opening", async () => {
  vi.mocked(api.getOrganizeFolders).mockResolvedValueOnce({ root: "/old", folders: ["/old/a"] });
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000 } } });
  const { result } = renderHook(
    () =>
      useOrganizeMove({
        currentPath: "/new",
        actionFiles: [],
        selectedPaths: new Set(),
        unavailable: false,
        redact: false,
        onFilesGone: () => {},
        onGone: () => {},
      }),
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    },
  );
  act(() => result.current.openFolderDialog());
  await waitFor(() => expect(result.current.folderDialogProps.root).toBe("/old"));
  act(() => result.current.folderDialogProps.onOpenChange(false));

  let answer: (v: { root: string; folders: string[] }) => void = () => {};
  vi.mocked(api.getOrganizeFolders).mockReturnValueOnce(new Promise((r) => (answer = r)));
  act(() => result.current.openFolderDialog());
  expect(result.current.folderDialogProps.root).toBeUndefined();
  await act(async () => answer({ root: "/new", folders: ["/new/b"] }));
  await waitFor(() => expect(result.current.folderDialogProps.folders).toEqual(["/new/b"]));
});
