// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { DragEndEvent } from "@dnd-kit/core";
import { MemoryRouter } from "react-router";

vi.mock("@/hooks/useConfirm", () => ({ useConfirm: () => vi.fn() }));

const drag = vi.hoisted(() => ({ end: null as null | ((e: DragEndEvent) => void) }));
vi.mock("@dnd-kit/core", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@dnd-kit/core")>();
  return {
    ...actual,
    DndContext: (p: { onDragEnd: (e: DragEndEvent) => void; children: React.ReactNode }) => {
      drag.end = p.onDragEnd;
      return <>{p.children}</>;
    },
  };
});
vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return { ...actual, api: { ...actual.api, reorderShow: vi.fn() } };
});
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { api } from "@/lib/api";
import { ReorderPanel } from "./ReorderPanel";
import { useShowReorder } from "@/hooks/useShowReorder";
import type { ShowEpisode } from "@/types/shows";

const ep = (id: number, season: number, episode: number, state = "filed"): ShowEpisode =>
  ({ id, season, episode, state, title: `Title ${id}`, thumbnail_url: null }) as ShowEpisode;
const episodes = [ep(1, 1, 1), ep(2, 1, 2), ep(3, 1, 3, "missing"), ep(4, 2, 1)];

const live = vi.hoisted(() => ({ list: null as unknown as ShowEpisode[] }));

function Harness() {
  const reorder = useShowReorder(7, live.list);
  return (
    <>
      <button onClick={reorder.enter}>Start</button>
      {reorder.active && <ReorderPanel reorder={reorder} episodes={live.list} syncing={false} />}
    </>
  );
}

const harness = () => (
  <MemoryRouter>
    <QueryClientProvider client={client}>
      <Harness />
    </QueryClientProvider>
  </MemoryRouter>
);
const client = new QueryClient();

const dragEnd = (active: number, over: number | string) =>
  act(() => drag.end?.({ active: { id: active }, over: { id: over } } as unknown as DragEndEvent));

beforeEach(() => {
  vi.mocked(api.reorderShow).mockResolvedValue({
    changed: 1,
    created: [],
    emptied: [2],
    removed: [],
  });
  live.list = episodes;
  view = render(harness());
  fireEvent.click(screen.getByText("Start"));
});
let view: ReturnType<typeof render>;
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("staged reorder", () => {
  it("shows rows that are not filed without a drag handle", () => {
    expect(screen.getAllByLabelText(/^Drag /)).toHaveLength(3);
    expect(screen.getByText("Title 3")).toBeTruthy();
    expect(screen.getByText("No changes yet")).toBeTruthy();
  });

  it("counts staged changes and touches nothing on the server until saved", () => {
    dragEnd(2, 1);
    expect(screen.getByText("2 changes")).toBeTruthy();
    expect(api.reorderShow).not.toHaveBeenCalled();
  });

  it("discard clears the stage", () => {
    dragEnd(2, 1);
    fireEvent.click(screen.getByText("Discard"));
    expect(screen.queryByText("Save order")).toBeNull();
  });

  it("previews, then saves the layout and the seasons the user chose to remove", async () => {
    dragEnd(4, 1);
    fireEvent.click(screen.getByText("Save order"));
    await waitFor(() => expect(screen.getByText("Remove Season 2")).toBeTruthy());
    expect(api.reorderShow).toHaveBeenLastCalledWith(
      7,
      [
        { season: 1, video_ids: [4, 1, 2] },
        { season: 2, video_ids: [] },
      ],
      { dryRun: true },
    );
    fireEvent.click(screen.getByLabelText("Remove Season 2"));
    fireEvent.click(screen.getAllByText("Save order").at(-1) as HTMLElement);
    await waitFor(() => expect(api.reorderShow).toHaveBeenCalledTimes(2));
    expect(api.reorderShow).toHaveBeenLastCalledWith(
      7,
      [
        { season: 1, video_ids: [4, 1, 2] },
        { season: 2, video_ids: [] },
      ],
      { removeSeasons: [2] },
    );
  });

  it("warns and blocks Save when a video is filed or removed meanwhile, but allows Discard", () => {
    dragEnd(2, 1);
    live.list = [...episodes, ep(9, 1, 4)];
    view.rerender(harness());
    expect(screen.getByRole("alert").textContent).toContain(
      "The show changed while you were reordering. Discard to reload.",
    );
    expect((screen.getByText("Save order") as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByText("Discard") as HTMLButtonElement).disabled).toBe(false);
  });

  it("moves a row to another season from its menu, without dragging", async () => {
    fireEvent.pointerDown(screen.getByLabelText("Move Title 1 to another season"), {
      button: 0,
      ctrlKey: false,
    });
    fireEvent.click(await screen.findByText("Move to Season 2"));
    expect(screen.getByText("2 changes")).toBeTruthy();
    expect(screen.getByLabelText("Season 2").textContent).toContain("Title 1");
  });

  it("a drop on the new season zone adds a season to the payload", async () => {
    dragEnd(2, "new-season-zone");
    expect(screen.getByLabelText("New season")).toBeTruthy();
    fireEvent.click(screen.getByText("Save order"));
    await waitFor(() => expect(api.reorderShow).toHaveBeenCalled());
    expect(vi.mocked(api.reorderShow).mock.calls[0]?.[1]).toContainEqual({
      season: null,
      video_ids: [2],
    });
  });
});
