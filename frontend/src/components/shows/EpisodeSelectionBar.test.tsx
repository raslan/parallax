// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { EpisodeSelectionBar } from "./EpisodeSelectionBar";
import type { ShowEpisode } from "@/types/shows";

vi.mock("@/hooks/useIsDesktop", () => ({ useIsDesktop: () => true }));
vi.mock("@/hooks/useMediaQuery", () => ({ useMediaQuery: () => true }));
vi.mock("@/hooks/useElementHeight", () => ({ useElementHeight: () => [0, () => {}] }));

afterEach(cleanup);

const row = (id: number): ShowEpisode => ({ id }) as ShowEpisode;

function setup(over: { forget?: boolean; busy?: boolean; movable?: ShowEpisode[] } = {}) {
  const onMove = vi.fn().mockResolvedValue(true);
  const onClear = vi.fn();
  const onForget = vi.fn().mockResolvedValue(over.forget ?? true);
  const onDelete = vi.fn().mockResolvedValue(true);
  render(
    <EpisodeSelectionBar
      picked={[row(1), row(2), row(3), row(4), row(5)]}
      forgettable={[row(2), row(3), row(4)]}
      deletable={[row(1)]}
      fetchable={[]}
      movable={over.movable ?? []}
      seasons={[1, 2, 3]}
      onMove={onMove}
      busy={over.busy}
      onClear={onClear}
      onForget={onForget}
      onDelete={onDelete}
      onRedownload={vi.fn()}
    />,
  );
  return { onClear, onForget, onDelete, onMove };
}

describe("EpisodeSelectionBar", () => {
  it("counts the rows each action fits and hides actions that fit none", () => {
    setup();
    expect(screen.getByText("5 selected")).toBeTruthy();
    expect(screen.getByText("Forget 3 of 5")).toBeTruthy();
    expect(screen.getByText("Delete 1 of 5")).toBeTruthy();
    expect(screen.queryByText(/Download again/)).toBeNull();
  });

  it("clears the pick after an action succeeds", async () => {
    const { onClear, onForget } = setup();
    fireEvent.click(screen.getByText("Forget 3 of 5"));
    await waitFor(() => expect(onClear).toHaveBeenCalled());
    expect(onForget).toHaveBeenCalledWith([row(2), row(3), row(4)]);
  });

  it("keeps the pick when the action fails or is declined", async () => {
    const { onClear, onForget } = setup({ forget: false });
    fireEvent.click(screen.getByText("Forget 3 of 5"));
    await waitFor(() => expect(onForget).toHaveBeenCalled());
    expect(onClear).not.toHaveBeenCalled();
  });

  it("disables the actions while a request is running", () => {
    setup({ busy: true });
    expect((screen.getByText("Delete 1 of 5") as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("EpisodeSelectionBar moves", () => {
  it("moves the filed picks to a new season and clears the pick", async () => {
    const { onClear, onMove } = setup({ movable: [row(1), row(2)] });
    fireEvent.click(screen.getByText("Move to new season 2 of 5"));
    await waitFor(() => expect(onClear).toHaveBeenCalled());
    expect(onMove).toHaveBeenCalledWith([row(1), row(2)], null);
  });

  it("offers each season a pick is not in, and none when nothing is movable", async () => {
    const { onMove } = setup({ movable: [{ id: 1, season: 1 } as ShowEpisode] });
    fireEvent.pointerDown(screen.getByText("Move to season…"), { button: 0, ctrlKey: false });
    expect(await screen.findByText("Season 2")).toBeTruthy();
    expect(screen.queryByText("Season 1")).toBeNull();
    fireEvent.click(screen.getByText("Season 3"));
    expect(onMove).toHaveBeenCalledWith([{ id: 1, season: 1 }], 3);
    cleanup();
    setup();
    expect(screen.queryByText("Move to season…")).toBeNull();
  });
});
