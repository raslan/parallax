// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ShowSettingsSheet } from "./ShowSettingsSheet";
import { useShowSettingsForm } from "@/hooks/useShowSettingsForm";
import type { Show, ShowSettingsPatch } from "@/types/shows";

const env = vi.hoisted(() => ({ desktop: true }));
vi.mock("@/hooks/useIsDesktop", () => ({ useIsDesktop: () => env.desktop }));
vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);

beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const show: Show = {
  id: 1,
  name: "Alpha",
  folder: "/shows/Alpha",
  episode_order: "playlist",
  write_metadata: true,
  options: {
    quality: "best",
    codec: "auto",
    download_subs: false,
    sub_langs: "en",
    impersonate: null,
    embed_metadata: true,
    embed_chapters: true,
  },
  created_at: null,
  last_synced_at: null,
  sources: [],
  episode_count: 0,
  season_count: 0,
  held_count: 0,
  missing_count: 0,
  syncing: false,
  has_poster: false,
  season_numbers_in_use: [],
};

const onChangeFolder = vi.fn();

function Harness({ save }: { save: (p: ShowSettingsPatch) => void }) {
  const form = useShowSettingsForm(show, save);
  return (
    <ShowSettingsSheet
      open
      onOpenChange={vi.fn()}
      showName={show.name}
      folder={show.folder}
      form={form}
      impersonateTargets={["chrome"]}
      onChangeFolder={onChangeFolder}
      onDelete={vi.fn()}
    />
  );
}

describe("ShowSettingsSheet", () => {
  it("shows the shared quality fields and the folder note", () => {
    env.desktop = true;
    render(<Harness save={vi.fn()} />);
    expect(screen.getByRole("radiogroup", { name: "Quality" })).toBeTruthy();
    expect(screen.getByRole("radiogroup", { name: "Codec" })).toBeTruthy();
    expect(screen.getByText("/shows/Alpha")).toBeTruthy();
  });

  it("hands changing the folder over instead of saving it", async () => {
    env.desktop = true;
    const save = vi.fn();
    render(<Harness save={save} />);
    fireEvent.click(screen.getByRole("button", { name: "Change folder" }));
    expect(onChangeFolder).toHaveBeenCalledTimes(1);
    await act(() => vi.advanceTimersByTimeAsync(700));
    expect(save).not.toHaveBeenCalled();
  });

  it("saves once, after a pause, with the whole settings", async () => {
    env.desktop = true;
    const save = vi.fn();
    render(<Harness save={save} />);
    fireEvent.click(screen.getByRole("radio", { name: "720p" }));
    fireEvent.click(screen.getByRole("radio", { name: "Upload date" }));
    expect(save).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(700));
    expect(save).toHaveBeenCalledTimes(1);
    const patch = save.mock.calls[0]![0] as ShowSettingsPatch;
    expect(patch.options.quality).toBe("720");
    expect(patch.episode_order).toBe("upload_date");
    expect(patch).not.toHaveProperty("folder");
    expect(patch.options.impersonate).toBeNull();
  });

  it("is a bottom sheet on a phone with the same fields", () => {
    env.desktop = false;
    render(<Harness save={vi.fn()} />);
    expect(screen.getByRole("dialog").className).toContain("rounded-t-xl");
    expect(screen.getByRole("radiogroup", { name: "Quality" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Done" })).toBeTruthy();
  });
});
