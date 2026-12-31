// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { FieldDef } from "@/hooks/useQueryBuilder";
import { videoFields } from "@/lib/videoFields";
import { catalogueToVideoFile } from "@/lib/videoFile";
import type { CatalogueRow } from "@/types/catalogue";
import { SmartSelectDialog } from "./SmartSelectDialog";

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
afterEach(cleanup);

const file = (id: number, name: string, duration: number) =>
  catalogueToVideoFile(
    {
      id,
      kind: "video",
      library_id: 1,
      rel_path: name,
      name,
      size: 1024,
      duration,
      has_thumbnail: false,
      has: [],
      missing: [],
    } as CatalogueRow,
    "/m",
  );
const rows = [file(1, "a.mp4", 5), file(2, "b.mp4", 500), file(3, "c.mp4", 900)];

function open(over: Partial<Parameters<typeof SmartSelectDialog<(typeof rows)[0]>>[0]> = {}) {
  const onSelect = vi.fn();
  const onOpenChange = vi.fn();
  render(
    <SmartSelectDialog
      open
      onOpenChange={onOpenChange}
      options={[]}
      rows={rows}
      registry={videoFields}
      estimate={(f) => f.size / 2}
      hasSelection={false}
      onSelect={onSelect}
      {...over}
    />,
  );
  return { onSelect, onOpenChange };
}
function shorterThan(seconds: string) {
  fireEvent.click(screen.getByRole("button", { name: "Add filter" }));
  fireEvent.click(screen.getByRole("option", { name: "Duration" }));
  fireEvent.change(screen.getByRole("spinbutton"), { target: { value: seconds } });
}

describe("SmartSelectDialog", () => {
  it("offers the page's shortcuts with their numbers, and closes on a pick", () => {
    const pick = vi.fn();
    const { onOpenChange } = open({
      options: [
        {
          id: "codec",
          label: "not HEVC",
          count: 2,
          bytes: 4096,
          estBytes: 1024,
          active: false,
          onSelect: pick,
        },
      ],
    });
    const shortcut = screen.getByRole("button", { name: /not HEVC/ });
    expect(shortcut.textContent).toMatch(/2 files.*4\.0 KB.*1\.0 KB.*-75%/);
    fireEvent.click(shortcut);
    expect(pick).toHaveBeenCalled();
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("selects what matches the conditions, saying how many and how much", () => {
    const { onSelect } = open();
    expect(screen.getByRole("button", { name: "Select" }).hasAttribute("disabled")).toBe(true);
    shorterThan("600");
    expect(screen.getByText("2.0 KB → 1.0 KB")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Select 2" }));
    expect(onSelect).toHaveBeenCalledWith([1, 2], false);
  });

  it("adds to a selection when there is one", () => {
    const { onSelect } = open({ hasSelection: true });
    shorterThan("60");
    fireEvent.click(screen.getByRole("button", { name: "Add to selection" }));
    expect(onSelect).toHaveBeenCalledWith([1], true);
  });

  it("says when nothing matches", () => {
    open();
    shorterThan("1");
    expect(screen.getByText("No file matches")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add to selection" })).toBeNull();
  });
});

it("never offers a condition on something that is only loaded on demand", () => {
  const onDemand: FieldDef<(typeof rows)[0]> = {
    ...videoFields[0]!,
    key: "found",
    label: "Nothing found",
    needs: "detections",
  };
  open({ registry: [...videoFields, onDemand] });
  fireEvent.click(screen.getByRole("button", { name: "Add filter" }));
  expect(screen.getByRole("option", { name: "Duration" })).toBeTruthy();
  expect(screen.queryByRole("option", { name: "Nothing found" })).toBeNull();
});
