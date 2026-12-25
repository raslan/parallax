// @vitest-environment jsdom
import { useState, type ReactNode } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useQueryBuilder } from "@/hooks/useQueryBuilder";
import { videoFields } from "@/lib/videoFields";
import { catalogueToVideoFile } from "@/lib/videoFile";
import { VIDEO_SORT_OPTIONS, type VideoSortKey } from "@/lib/videoRows";
import { closeViewOptions, openViewOptions } from "@/test/viewOptions";
import type { VideoFile } from "@/types/file";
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

function Page({
  files = [],
  ...extra
}: {
  files?: VideoFile[];
  before?: ReactNode;
  className?: string;
  triggerClassName?: string;
  searchLabel?: string;
  extraActive?: number;
}) {
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [size, setSize] = useState(180);
  const [sortKey, setSortKey] = useState<VideoSortKey>("filename");
  const [dir, setDir] = useState<"asc" | "desc">("asc");
  const [search, setSearch] = useState("");
  const builder = useQueryBuilder(videoFields);
  return (
    <>
      <ViewFilterSheet
        layout={{ mode: viewMode, onMode: setViewMode, size, onSize: setSize }}
        sort={{
          options: VIDEO_SORT_OPTIONS,
          key: sortKey,
          onKey: setSortKey,
          dir,
          onDir: () => setDir((d) => (d === "asc" ? "desc" : "asc")),
        }}
        search={search}
        onSearch={setSearch}
        registry={videoFields}
        builder={builder}
        {...extra}
      />
      <ul data-testid="files">
        {files
          .filter((f) => builder.evaluate(f))
          .map((f) => (
            <li key={f.filename}>{f.filename}</li>
          ))}
      </ul>
    </>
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

  it("filters by codec, picked by name, with is and is not", async () => {
    const file = (name: string, codec?: string) =>
      catalogueToVideoFile(
        {
          id: 1,
          kind: "video",
          library_id: 1,
          rel_path: name,
          name,
          codec,
          has_thumbnail: false,
          has: [],
          missing: [],
        },
        "/m",
      );
    render(
      <Page files={[file("old.avi", "mpeg4"), file("new.mkv", "hevc"), file("unread.mp4")]} />,
    );
    const shown = () =>
      within(screen.getByTestId("files"))
        .queryAllByText(/./)
        .map((el) => el.textContent);
    expect(shown()).toEqual(["old.avi", "new.mkv", "unread.mp4"]);

    const sheet = await openViewOptions();
    fireEvent.click(within(sheet).getByRole("button", { name: "Add filter" }));
    fireEvent.click(await screen.findByRole("option", { name: "Codec" }));
    fireEvent.click(within(sheet).getByRole("radio", { name: "HEVC (H.265)" }));
    expect(shown()).toEqual(["new.mkv"]);

    const operator = within(sheet)
      .getAllByRole("combobox")
      .find((el) => el.textContent === "is")!;
    fireEvent.keyDown(operator, { key: "ArrowDown" });
    fireEvent.click(await screen.findByRole("option", { name: "is not" }));
    expect(shown()).toEqual(["old.avi"]);

    fireEvent.click(within(sheet).getByRole("button", { name: "Done" }));
    expect(within(sheet).getByRole("button", { name: /Codec\s*≠\s*HEVC \(H\.265\)/ })).toBeTruthy();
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

  it("puts a page's own settings above the view part, and adds its classes", async () => {
    render(
      <Page before={<p>Own setting</p>} className="own-sheet" triggerClassName="own-trigger" />,
    );
    expect(screen.getByRole("button", { name: "View & Filter" }).className).toContain(
      "own-trigger",
    );
    const sheet = await openViewOptions();
    expect(sheet.className).toContain("own-sheet");
    const own = within(sheet).getByText("Own setting");
    const sort = within(sheet).getByRole("combobox", { name: "Sort" });
    expect(own.compareDocumentPosition(sort) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("counts what the page narrows besides the name and the conditions", () => {
    render(<Page extraActive={1} />);
    expect(screen.getByRole("button", { name: "View & Filter, 1 active" })).toBeTruthy();
  });

  it("clears the name box with its button or Escape, and takes a page's own label", async () => {
    media.desktop = false;
    render(<Page searchLabel="Filter by file name" />);
    await openViewOptions();
    const box = screen.getByRole("textbox", { name: "Filter by file name" });
    fireEvent.change(box, { target: { value: "rain" } });

    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect((box as HTMLInputElement).value).toBe("");

    fireEvent.change(box, { target: { value: "rain" } });
    fireEvent.keyDown(box, { key: "Escape" });
    expect((box as HTMLInputElement).value).toBe("");
    expect(screen.getByRole("dialog", { name: "View & Filter" })).toBeTruthy();
  });

  describe("naming a file on a phone", () => {
    const nameBox = () => screen.getByLabelText("Filter by name…");

    it("pins the sheet to the top with no dimming, leaving only the name box", async () => {
      media.desktop = false;
      render(<Page />);
      const sheet = await openViewOptions();
      expect(sheet.className).toContain("bottom-0");

      act(() => nameBox().focus());
      expect(sheet.className).toContain("top-0");
      expect(screen.getByText(/Press Done on the keyboard/)).toBeTruthy();
      expect(within(sheet).queryByRole("combobox", { name: "Sort" })).toBeNull();
      expect(document.querySelector(".fixed.inset-0[class*='bg-black']")).toBeNull();

      fireEvent.blur(nameBox());
      expect(sheet.className).not.toContain("top-0");
      expect(within(sheet).getByRole("combobox", { name: "Sort" })).toBeTruthy();
    });

    it("keeps the filters it holds while pinned", async () => {
      media.desktop = false;
      render(<Page />);
      const sheet = await openViewOptions();
      fireEvent.click(within(sheet).getByRole("button", { name: "Add filter" }));
      fireEvent.click(await screen.findByText("Duration"));

      act(() => nameBox().focus());
      fireEvent.blur(nameBox());

      expect(within(sheet).getByText("Duration")).toBeTruthy();
    });

    it("never moves the side sheet on desktop", async () => {
      render(<Page />);
      const sheet = await openViewOptions();
      expect(sheet.className).toContain("right-0");
      expect(screen.queryByText(/Press Done on the keyboard/)).toBeNull();
    });
  });
});
