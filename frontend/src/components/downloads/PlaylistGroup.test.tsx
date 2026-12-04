// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import type { VirtualizedGridProps } from "@/components/VirtualizedGrid";
import type { DownloadItem } from "@/types/download";
import { PlaylistGroup } from "./PlaylistGroup";

const grid = vi.hoisted(() => ({ props: null as unknown, desktop: false }));
vi.mock("@/components/VirtualizedGrid", () => ({
  VirtualizedGrid: (props: unknown) => {
    grid.props = props;
    return null;
  },
}));
vi.mock("@/hooks/useIsDesktop", () => ({ useIsDesktop: () => grid.desktop }));

afterEach(cleanup);

function renderGroup(desktop: boolean) {
  grid.desktop = desktop;
  render(
    <div style={{ overflowY: "auto" }} data-testid="page">
      <PlaylistGroup
        title="A playlist"
        items={[{ id: 1, status: "completed", progress: 100 } as DownloadItem]}
        onPlay={vi.fn()}
        onClear={vi.fn()}
        onDeleteFile={vi.fn()}
        onRetry={vi.fn()}
      />
    </div>,
  );
  return grid.props as VirtualizedGridProps<DownloadItem>;
}

describe("PlaylistGroup", () => {
  // A scrolling box inside a scrolling page traps a finger.
  it("scrolls with the page on a phone", () => {
    const props = renderGroup(false);
    expect(props.scrollElement).toBe(document.querySelector("[data-testid=page]"));
  });

  it("keeps its own capped scroller on desktop", () => {
    const props = renderGroup(true);
    expect(props.scrollElement).toBeUndefined();
    expect(props.maxHeight).toBe("50vh");
  });
});
