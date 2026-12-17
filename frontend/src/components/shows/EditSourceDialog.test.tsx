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
    renumber: undefined,
    renumberLoading: false,
    renumberFailed: false,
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

  it("offers to move the videos already in the season only when the season exists", () => {
    open();
    expect(screen.queryByRole("checkbox", { name: /move the videos already/ })).toBeNull();
    cleanup();
    open({}, source({ season_locked: true }));
    const box = screen.getByRole("checkbox", {
      name: /Also move the videos already in this season/,
    });
    expect(box.getAttribute("aria-checked")).toBe("false");
    cleanup();
    open({}, source({ season_locked: true, season_rule: "cuts" }));
    expect(screen.getByRole("checkbox", { name: /Also move the videos already/ })).toBeTruthy();
    cleanup();
    open({}, source({ season_locked: true, season_rule: "year" }));
    expect(screen.queryByRole("checkbox", { name: /Also move the videos already/ })).toBeNull();
  });

  it("hides the option when the rule is being changed", () => {
    const s = source({ season_locked: true });
    open({ draft: { ...draftOf(s), seasonsChoice: "cuts" } }, s);
    expect(screen.queryByRole("checkbox", { name: /Also move the videos already/ })).toBeNull();
  });

  it("unlocks the number when the option is on, and reports the tick", () => {
    const s = source({ season_locked: true });
    const p = open({}, s);
    expect((screen.getByLabelText("Season number") as HTMLInputElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("checkbox", { name: /Also move the videos already/ }));
    expect(p.onDraft).toHaveBeenCalledWith(expect.objectContaining({ moveExisting: true }));
    cleanup();
    open({ draft: { ...draftOf(s), moveExisting: true } }, s);
    expect((screen.getByLabelText("Season number") as HTMLInputElement).disabled).toBe(false);
  });

  it("puts the number back when the option is turned off", () => {
    const s = source({ season_locked: true });
    const p = open({ draft: { ...draftOf(s), moveExisting: true, seasonNumber: "8" } }, s);
    fireEvent.click(screen.getByRole("checkbox", { name: /Also move the videos already/ }));
    expect(p.onDraft).toHaveBeenCalledWith(
      expect.objectContaining({ moveExisting: false, seasonNumber: "3" }),
    );
  });

  it("builds the line from the server's numbers", () => {
    const s = source({ season_locked: true });
    open(
      {
        draft: { ...draftOf(s), moveExisting: true, seasonNumber: "5" },
        renumber: {
          season: 3,
          to: 5,
          renamed: 12,
          files: 11,
          held: 2,
          records: 0,
          refusal: null,
        },
      },
      s,
    );
    expect(
      screen.getByText(
        /12 videos in Season 3 will be renamed to Season 5; the files on disk are renamed too/,
      ),
    ).toBeTruthy();
    expect(screen.getByText(/2 held videos keep their files/)).toBeTruthy();
  });

  it("shows loading, a failure and a refusal in plain words", () => {
    const s = source({ season_locked: true });
    const draft = { ...draftOf(s), moveExisting: true, seasonNumber: "5" };
    open({ draft, renumberLoading: true }, s);
    expect(screen.getByText(/Counting the videos in Season 3/)).toBeTruthy();
    cleanup();
    open({ draft, renumberFailed: true }, s);
    expect(screen.getByRole("alert").textContent).toMatch(/could not be checked/);
    cleanup();
    open(
      {
        draft,
        renumber: {
          season: null,
          to: 5,
          renamed: 0,
          files: 0,
          held: 0,
          records: 0,
          refusal: "Season 5 is already in use. To merge into it, use Move on the episode table.",
        },
      },
      s,
    );
    expect(screen.getByRole("alert").textContent).toMatch(/use Move on the episode table/);
  });

  it("says a rule change reaches new videos only", () => {
    const s = source();
    open({ draft: { ...draftOf(s), seasonsChoice: "uploader" } }, s);
    expect(screen.getByText(/new rule applies to new videos only/)).toBeTruthy();
    cleanup();
    open();
    expect(screen.queryByText(/new rule applies to new videos only/)).toBeNull();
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
