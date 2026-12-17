// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { SourceList } from "./SourceList";
import type { ShowSource } from "@/types/shows";

const env = vi.hoisted(() => ({ desktop: true }));
vi.mock("@/hooks/useIsDesktop", () => ({ useIsDesktop: () => env.desktop }));

afterEach(cleanup);

const source = (id: number, title: string): ShowSource => ({
  id,
  show_id: 1,
  position: id,
  url: `https://y/${id}`,
  kind: "playlist",
  title,
  season_rule: "fixed",
  season_number: id,
  hold_for_review: id === 2,
  include_shorts: false,
  include_live: false,
  first_sync_mode: "all",
  first_sync_value: null,
  first_synced_at: null,
  season_locked: false,
});

const renderList = (sources: ShowSource[]) =>
  render(<SourceList sources={sources} onAdd={vi.fn()} onEdit={vi.fn()} onRemove={vi.fn()} />);

describe("SourceList", () => {
  it("is open on a desktop and shows each source with its season", () => {
    env.desktop = true;
    renderList([source(1, "Part One"), source(2, "Part Two")]);
    expect(screen.getByText("Part One")).toBeTruthy();
    expect(screen.getByText("Season 2")).toBeTruthy();
    expect(screen.getByText("Held")).toBeTruthy();
  });

  it("labels a single video as a video", () => {
    env.desktop = true;
    renderList([{ ...source(1, "One clip"), kind: "video" }]);
    expect(screen.getByText("Video:")).toBeTruthy();
    expect(screen.getByText("One clip")).toBeTruthy();
  });

  it("edits a source from its pencil", () => {
    env.desktop = true;
    const onEdit = vi.fn();
    const sources = [source(1, "Part One"), source(2, "Part Two")];
    render(<SourceList sources={sources} onAdd={vi.fn()} onEdit={onEdit} onRemove={vi.fn()} />);
    fireEvent.click(screen.getByLabelText("Edit Part Two"));
    expect(onEdit).toHaveBeenCalledWith(sources[1]);
  });

  it("starts folded away on a phone and opens from its heading", () => {
    env.desktop = false;
    renderList([source(1, "Part One")]);
    expect(screen.queryByText("Part One")).toBeNull();
    fireEvent.click(screen.getByText(/Sources · 1/));
    expect(screen.getByText("Part One")).toBeTruthy();
  });

  it("offers a search only above five sources", () => {
    env.desktop = true;
    renderList([1, 2, 3, 4, 5].map((i) => source(i, `S${i}`)));
    expect(screen.queryByLabelText("Search sources…")).toBeNull();
    cleanup();
    renderList([1, 2, 3, 4, 5, 6].map((i) => source(i, `S${i}`)));
    fireEvent.change(screen.getByLabelText("Search sources…"), { target: { value: "s6" } });
    expect(screen.queryByText("S1")).toBeNull();
    expect(screen.getByText("S6")).toBeTruthy();
  });
});
