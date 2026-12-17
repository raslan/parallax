// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { EditSourceDialog, type EditSourceDialogProps } from "./EditSourceDialog";
import { draftOf } from "@/lib/editSource";
import type { ShowSource } from "@/types/shows";

vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);

afterEach(cleanup);

const source = (over: Partial<ShowSource> = {}): ShowSource => ({
  id: 1,
  show_id: 1,
  position: 0,
  url: "https://y/@a",
  kind: "channel",
  title: "Alpha",
  season_rule: "fixed",
  season_number: 3,
  hold_for_review: false,
  include_shorts: false,
  include_live: false,
  first_sync_mode: "all",
  first_sync_value: null,
  first_synced_at: null,
  season_locked: false,
  ...over,
});

function open(over: Partial<EditSourceDialogProps> = {}, s: ShowSource = source()) {
  const props: EditSourceDialogProps = {
    source: s,
    draft: draftOf(s),
    onDraft: vi.fn(),
    preview: undefined,
    previewLoading: false,
    previewFailed: false,
    clash: false,
    numberInvalid: false,
    canSave: true,
    saving: false,
    onCancel: vi.fn(),
    onSave: vi.fn(),
    onSelect: vi.fn(),
    ...over,
  };
  render(<EditSourceDialog {...props} />);
  return props;
}

describe("EditSourceDialog", () => {
  it("says that changes apply to future syncs only", () => {
    open();
    expect(screen.getByText(/future syncs only/)).toBeTruthy();
    expect(screen.getByText(/Nothing already in the show/)).toBeTruthy();
  });

  it("reports a typed season number through the draft", () => {
    const p = open();
    fireEvent.change(screen.getByLabelText("Season number"), { target: { value: "7" } });
    expect(p.onDraft).toHaveBeenCalledWith(expect.objectContaining({ seasonNumber: "7" }));
  });

  it("shows the clash inline and blocks Save", () => {
    open({ clash: true, canSave: false });
    expect(screen.getByRole("alert").textContent).toMatch(/already used in the show/);
    const save = screen.getByRole("button", { name: "Save changes" }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
  });

  it("disables the number, with the reason, when the season exists", () => {
    open({}, source({ season_locked: true }));
    expect((screen.getByLabelText("Season number") as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByText(/season already exists/)).toBeTruthy();
  });

  it("hides the number for a rule that has none", () => {
    open({}, source({ season_rule: "year" }));
    expect(screen.queryByLabelText("Season number")).toBeNull();
  });

  it("offers Shorts and Live streams for a channel but not for a playlist", () => {
    open();
    expect(screen.getByRole("checkbox", { name: "Shorts" })).toBeTruthy();
    cleanup();
    open({}, source({ kind: "playlist" }));
    expect(screen.queryByRole("checkbox", { name: "Shorts" })).toBeNull();
  });

  it("shows the count of what turning a kind on would fetch", () => {
    const s = source();
    open({
      draft: { ...draftOf(s), shorts: true },
      preview: {
        shorts: { direction: "on", supported: true, count: 12, held: 0, episode_ids: [] },
        live: null,
      },
    });
    expect(screen.getByText(/12 more videos would be fetched on the next sync/)).toBeTruthy();
  });

  it("shows a loading line, then an unavailable one that still allows Save", () => {
    const s = source();
    const draft = { ...draftOf(s), shorts: true };
    open({ draft, previewLoading: true });
    expect(screen.getByText(/Counting Shorts/)).toBeTruthy();
    cleanup();
    open({ draft, previewFailed: true });
    expect(screen.getByText(/could not be counted/)).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: "Save changes" }) as HTMLButtonElement).disabled,
    ).toBe(false);
  });

  it("treats an unlisted count as unavailable", () => {
    const s = source();
    open({
      draft: { ...draftOf(s), live: true },
      preview: {
        shorts: null,
        live: { direction: "on", supported: true, count: null, held: 0, episode_ids: [] },
      },
    });
    expect(screen.getByText(/could not be counted/)).toBeTruthy();
  });

  it("says what stays when a kind is turned off and offers to select it", () => {
    const s = source({ include_shorts: true });
    const p = open(
      {
        draft: { ...draftOf(s), shorts: false },
        preview: {
          shorts: { direction: "off", supported: true, count: 4, held: 2, episode_ids: [5, 6] },
          live: null,
        },
      },
      s,
    );
    expect(screen.getByText(/4 videos already in the show will stay/)).toBeTruthy();
    expect(screen.getByText(/2 videos held for review stay too/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Select them in the episode list" }));
    expect(p.onSelect).toHaveBeenCalledWith([5, 6]);
  });

  it("offers no selection when none are in the show", () => {
    const s = source({ include_shorts: true });
    open(
      {
        draft: { ...draftOf(s), shorts: false },
        preview: {
          shorts: { direction: "off", supported: true, count: 0, held: 0, episode_ids: [] },
          live: null,
        },
      },
      s,
    );
    expect(screen.getByText(/none are in the show yet/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Select them/ })).toBeNull();
  });

  it("offers a video only its season number and hold for review", () => {
    open({}, source({ kind: "video", title: "One clip" }));
    expect(screen.getByLabelText("Season number")).toBeTruthy();
    expect(screen.getByText("Hold for review")).toBeTruthy();
    expect(screen.queryByText("Seasons")).toBeNull();
    expect(screen.queryByText("Shorts")).toBeNull();
  });
});
