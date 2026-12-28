// @vitest-environment jsdom
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  api: { getOrganizeFolders: vi.fn() },
}));

import { api, qk } from "@/lib/api";
import { useOrganizeMove } from "./useOrganizeMove";

const FIRST = { root: "/old", folders: ["/old/a"] };

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000 } } });
  const view = renderHook(
    ({ root }) =>
      useOrganizeMove({
        root,
        currentPath: root,
        actionFiles: [],
        selectedPaths: new Set(),
        unavailable: false,
        redact: false,
        onFilesGone: () => {},
        onGone: () => {},
      }),
    {
      initialProps: { root: "/old" },
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    },
  );
  return { client, ...view };
}

async function openFirst() {
  vi.mocked(api.getOrganizeFolders).mockResolvedValueOnce(FIRST);
  const view = setup();
  act(() => view.result.current.openFolderDialog());
  await waitFor(() => expect(view.result.current.folderDialogProps.root).toBe("/old"));
  return view;
}

it("never shows another root's folders", async () => {
  const { result, rerender } = await openFirst();
  act(() => result.current.folderDialogProps.onOpenChange(false));
  vi.mocked(api.getOrganizeFolders).mockResolvedValueOnce({ root: "/new", folders: ["/new/b"] });
  rerender({ root: "/new" });
  act(() => result.current.openFolderDialog());
  expect(result.current.folderDialogProps.root).toBeUndefined();
  await waitFor(() => expect(result.current.folderDialogProps.folders).toEqual(["/new/b"]));
});

it("keeps the open dialog's folders while a finished scan reads them again", async () => {
  const { result, client } = await openFirst();
  let fail: () => void = () => {};
  vi.mocked(api.getOrganizeFolders).mockReturnValueOnce(
    new Promise((_, reject) => (fail = () => reject(new Error("offline")))),
  );
  await act(async () => {
    void client.invalidateQueries({ queryKey: qk.organizeFolder() });
    await new Promise((r) => setTimeout(r, 20));
  });
  expect(result.current.folderDialogProps.folders).toEqual(FIRST.folders);
  await act(async () => fail());
  await waitFor(() => expect(result.current.folderDialogProps.loadError).toBeTruthy());
  expect(result.current.folderDialogProps.folders).toEqual(FIRST.folders);
});
