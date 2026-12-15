// @vitest-environment jsdom
import { useState } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useQueryBuilder } from "@/hooks/useQueryBuilder";
import { videoFields } from "@/lib/videoFields";
import { VIDEO_SORT_OPTIONS, type VideoSortKey } from "@/lib/videoRows";
import { closeViewOptions, openViewOptions } from "@/test/viewOptions";
import { ViewFilterSheet } from "./ViewFilterSheet";

const media = vi.hoisted(() => ({ desktop: true }));
vi.mock("@/hooks/useMediaQuery", () => ({
  useMediaQuery: (q: string) => (q.includes("min-width") ? media.desktop : false),
}));

beforeAll(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  Element.prototype.scrollIntoView = () => {};
});

afterEach(() => {
  cleanup();
  media.desktop = true;
});

function Page() {
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [size, setSize] = useState(180);
  const [sortKey, setSortKey] = useState<VideoSortKey>("filename");
  const [dir, setDir] = useState<"asc" | "desc">("asc");
  const [search, setSearch] = useState("");
  const builder = useQueryBuilder(videoFields);
  return (
    <ViewFilterSheet
      viewMode={viewMode}
      onViewMode={setViewMode}
      cardSize={size}
      onCardSize={setSize}
      sortOptions={VIDEO_SORT_OPTIONS}
      sortKey={sortKey}
      onSortKey={setSortKey}
      sortDir={dir}
      onSortDir={() => setDir((d) => (d === "asc" ? "desc" : "asc"))}
      search={search}
      onSearch={setSearch}
      registry={videoFields}
      builder={builder}
    />
  );
}

describe("ViewFilterSheet", () => {
  it("keeps the name box in the sheet on a phone only", async () => {
    render(<Page />);
    const desktop = await openViewOptions();
    expect(within(desktop).queryByLabelText("Filter by name…")).toBeNull();
    cleanup();

    media.desktop = false;
    render(<Page />);
    const phone = await openViewOptions();
    expect(within(phone).getByLabelText("Filter by name…")).toBeTruthy();
  });

  it("counts filters only: not sort, layout or card size", async () => {
    media.desktop = false;
    render(<Page />);
    let sheet = await openViewOptions();
    fireEvent.click(within(sheet).getByRole("button", { name: "List view" }));
    fireEvent.click(within(sheet).getByRole("button", { name: /^Descending|^Ascending/ }));
    closeViewOptions();
    expect(screen.getByRole("button", { name: "View & Filter" })).toBeTruthy();

    sheet = await openViewOptions();
    fireEvent.change(within(sheet).getByLabelText("Filter by name…"), {
      target: { value: "holiday" },
    });
    closeViewOptions();
    expect(screen.getByRole("button", { name: "View & Filter, 1 active" })).toBeTruthy();
  });

  it("counts each filter clause and puts the filters after the view settings", async () => {
    render(<Page />);
    const sheet = await openViewOptions();
    fireEvent.click(within(sheet).getByRole("button", { name: "Add filter" }));
    fireEvent.click(await screen.findByText("Duration"));
    closeViewOptions();
    expect(screen.getByRole("button", { name: "View & Filter, 1 active" })).toBeTruthy();

    const again = await openViewOptions();
    const sort = within(again).getByRole("combobox", { name: "Sort" });
    const filters = within(again).getByText("Filters");
    expect(sort.compareDocumentPosition(filters) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("offers the video fields, including framerate, and no image detections", async () => {
    render(<Page />);
    const sheet = await openViewOptions();
    fireEvent.click(within(sheet).getByRole("button", { name: "Add filter" }));
    expect(await screen.findByText("Resolution")).toBeTruthy();
    expect(screen.getByText("Framerate")).toBeTruthy();
    expect(screen.queryByText("Detection Labels")).toBeNull();
  });

  it("is a bottom drawer on a phone and a side sheet on desktop", async () => {
    media.desktop = false;
    render(<Page />);
    const phone = await openViewOptions();
    expect(phone.className).toContain("bottom-0");
    cleanup();

    media.desktop = true;
    render(<Page />);
    const desktop = await openViewOptions();
    expect(desktop.className).toContain("right-0");
  });
});
