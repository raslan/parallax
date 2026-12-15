// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { AddFolderDialog } from "./AddFolderDialog";

vi.mock("@/lib/api", async (importActual) => ({
  ...(await importActual<typeof import("@/lib/api")>()),
  api: { previewLibraryFolder: vi.fn(), createLibraryFolder: vi.fn() },
}));
const preview = vi.mocked(api.previewLibraryFolder);
const create = vi.mocked(api.createLibraryFolder);

beforeAll(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});

afterEach(() => {
  cleanup();
  preview.mockReset();
  create.mockReset();
});

function open(onAdded = vi.fn()) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AddFolderDialog open onOpenChange={() => {}} onAdded={onAdded} />
    </QueryClientProvider>,
  );
  return onAdded;
}

async function typePath(path: string) {
  const input = screen.getByLabelText("Folder");
  fireEvent.change(input, { target: { value: path } });
  fireEvent.blur(input);
  await screen.findAllByText(/files?$/, { selector: "span" });
}

const tick = (name: RegExp) => screen.getByRole("checkbox", { name }) as HTMLButtonElement;

describe("AddFolderDialog", () => {
  it("shows what the folder holds and ticks only the types it has files of", async () => {
    preview.mockResolvedValue({ video: 3, image: 0, audio: 1 });
    open();
    await typePath("/media/a");

    expect(screen.getByText("3 files")).toBeTruthy();
    expect(screen.getByText("0 files")).toBeTruthy();
    expect(tick(/Videos/).getAttribute("aria-checked")).toBe("true");
    expect(tick(/Images/).getAttribute("aria-checked")).toBe("false");
    expect(tick(/Audio/).getAttribute("aria-checked")).toBe("true");
  });

  it("adds the ticked types, with the owner's change, and hands back the folder", async () => {
    preview.mockResolvedValue({ video: 3, image: 5, audio: 0 });
    const folder = { id: 1, name: "a", path: "/media/a", libraries: [] } as never;
    create.mockResolvedValue(folder);
    const onAdded = open();
    await typePath("/media/a");

    fireEvent.click(tick(/Images/));
    fireEvent.click(screen.getByRole("button", { name: "Add folder" }));

    await waitFor(() => expect(onAdded).toHaveBeenCalledWith(folder));
    expect(create).toHaveBeenCalledWith({ path: "/media/a", kinds: ["video"] });
  });

  it("keeps the server's refusal in the dialog and does not report an add", async () => {
    preview.mockResolvedValue({ video: 1, image: 0, audio: 0 });
    create.mockRejectedValue(new Error("This folder overlaps the Video library “Movies”."));
    const onAdded = open();
    await typePath("/media/a/b");

    fireEvent.click(screen.getByRole("button", { name: "Add folder" }));

    expect((await screen.findByRole("alert")).textContent).toContain("overlaps the Video library");
    expect(onAdded).not.toHaveBeenCalled();
  });

  it("counts a changed path first instead of adding it with the old path's ticks", async () => {
    preview.mockResolvedValueOnce({ video: 10, image: 0, audio: 0 });
    preview.mockResolvedValueOnce({ video: 0, image: 4, audio: 0 });
    open();
    await typePath("/media/a");

    // Enter in the box submits without leaving it, so the new path was never counted.
    fireEvent.change(screen.getByLabelText("Folder"), { target: { value: "/media/b" } });
    fireEvent.click(screen.getByRole("button", { name: "Add folder" }));

    expect((await screen.findByRole("alert")).textContent).toContain(
      "Check what this folder holds",
    );
    expect(create).not.toHaveBeenCalled();
    await waitFor(() => expect(tick(/Images/).getAttribute("aria-checked")).toBe("true"));
    expect(tick(/Videos/).getAttribute("aria-checked")).toBe("false");
  });

  it("asks for a type instead of adding nothing", async () => {
    preview.mockResolvedValue({ video: 0, image: 0, audio: 0 });
    open();
    await typePath("/media/empty");

    fireEvent.click(screen.getByRole("button", { name: "Add folder" }));

    expect((await screen.findByRole("alert")).textContent).toBe("Tick at least one type.");
    expect(create).not.toHaveBeenCalled();
  });
});
