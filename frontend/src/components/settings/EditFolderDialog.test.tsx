// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { api } from "@/lib/api";
import type { LibraryFolder } from "@/types/libraryFolder";
import { EditFolderDialog } from "./EditFolderDialog";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const folder: LibraryFolder = {
  id: 1,
  name: "Holidays",
  path: "/media/holidays",
  libraries: [],
  removed_kinds: [],
  obs_media_start: "/media/holidays/Photos",
  obs_audio_start: null,
};

describe("EditFolderDialog start folders", () => {
  it("offers Clear only for a set start, and saves it as empty", async () => {
    const save = vi.spyOn(api, "updateLibraryFolder").mockResolvedValue(folder);
    render(
      <TooltipProvider>
        <EditFolderDialog folder={folder} onClose={() => {}} onSaved={() => {}} />
      </TooltipProvider>,
    );
    expect(screen.queryByRole("button", { name: /^Clear Observatory Audio/ })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /^Clear Observatory starts at/ }));
    expect(screen.queryByRole("button", { name: /^Clear/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(save).toHaveBeenCalledWith(1, {
        name: "Holidays",
        obs_media_start: "",
        obs_audio_start: "",
      }),
    );
  });
});
