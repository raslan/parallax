// @vitest-environment jsdom
import { useState, type ComponentProps } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { stubLayout } from "@/test-layout";
import { folderMap } from "@/lib/folderTree";
import { FolderPicker } from "./FolderPicker";

beforeAll(() => stubLayout());
afterEach(cleanup);

const PATHS = ["Notes", "Talks", "Talks/2024", "Talks/2024/Spring", "Talks/2025"];

function Harness({
  chosen = null,
  onChange,
  ...props
}: Partial<ComponentProps<typeof FolderPicker>> & { chosen?: string | null }) {
  const [value, setValue] = useState(chosen);
  return (
    <FolderPicker
      label="Folders"
      top=""
      topName="Library"
      folders={folderMap("", PATHS)}
      all={PATHS}
      {...props}
      value={value}
      onChange={(path) => {
        onChange?.(path);
        setValue(path);
      }}
    />
  );
}

const row = (name: string | RegExp) => screen.getByRole("treeitem", { name });
const names = () => screen.getAllByRole("treeitem").map((r) => r.getAttribute("aria-label"));
const search = (text: string) =>
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: text } });
const key = (k: string) => fireEvent.keyDown(screen.getByRole("tree"), { key: k });
const active = () => {
  const id = screen.getByRole("tree").getAttribute("aria-activedescendant") ?? "";
  return document.getElementById(id)?.getAttribute("aria-label");
};

describe("the tree", () => {
  it("opens at the chosen folder", () => {
    render(<Harness chosen="Talks/2024" />);
    expect(names()).toEqual(["Library", "Notes", "Talks", "2024", "2025"]);
    expect(row("2024").getAttribute("aria-selected")).toBe("true");
    expect(row("2024").getAttribute("aria-level")).toBe("3");
    expect(screen.getByText("Library / Talks / 2024")).toBeTruthy();
  });

  it("picks and opens a clicked row", () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    fireEvent.click(row("Talks"));
    expect(onChange).toHaveBeenCalledWith("Talks");
    expect(row("Talks").getAttribute("aria-expanded")).toBe("true");
    expect(row("2025")).toBeTruthy();
  });

  it("opens and closes with the chevron without picking", () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    fireEvent.click(within(row("Talks")).getByTestId("folder-toggle"));
    expect(row("2025")).toBeTruthy();
    fireEvent.click(within(row("Talks")).getByTestId("folder-toggle"));
    expect(screen.queryByRole("treeitem", { name: "2025" })).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("shows why a blocked folder cannot be picked, and still opens it", () => {
    const onChange = vi.fn();
    render(
      <Harness onChange={onChange} blocked={(p) => (p === "Talks" ? "Already here" : undefined)} />,
    );
    expect(row("Talks").getAttribute("aria-disabled")).toBe("true");
    expect(within(row("Talks")).getByText("Already here")).toBeTruthy();
    fireEvent.click(row("Talks"));
    expect(onChange).not.toHaveBeenCalled();
    expect(row("2025")).toBeTruthy();
  });

  it("asks for a folder that is not loaded", () => {
    const onOpen = vi.fn();
    render(<Harness folders={new Map([["", ["Talks"]]])} onOpen={onOpen} />);
    expect(onOpen).not.toHaveBeenCalled();
    fireEvent.click(row("Talks"));
    expect(onOpen).toHaveBeenCalledWith("Talks");
  });

  it("shows a folder's error on its row", () => {
    render(<Harness errors={new Map([["Notes", "Permission denied"]])} />);
    expect(within(row("Notes")).getByText("Permission denied")).toBeTruthy();
  });

  it("draws only the rows in view", () => {
    const many = Array.from({ length: 5000 }, (_, i) => `Folder ${i}`);
    render(<Harness folders={folderMap("", many)} all={many} />);
    expect(screen.getAllByRole("treeitem").length).toBeLessThan(100);
  });

  it("offers the level above only when there is one", () => {
    const onUp = vi.fn();
    const { rerender } = render(<Harness />);
    expect(screen.queryByRole("button", { name: "Up one level" })).toBeNull();
    rerender(<Harness onUp={onUp} />);
    fireEvent.click(screen.getByRole("button", { name: "Up one level" }));
    expect(onUp).toHaveBeenCalled();
  });
});

describe("the keyboard", () => {
  it("keeps the focus on the tree, since a clicked row can scroll out of the page", () => {
    render(<Harness />);
    expect(screen.getByRole("tree").tabIndex).toBe(0);
    for (const r of screen.getAllByRole("treeitem")) expect(r.hasAttribute("tabindex")).toBe(false);
  });

  it("moves, opens, closes and picks", () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    expect(active()).toBe("Library");
    key("End");
    expect(active()).toBe("Talks");
    key("ArrowRight");
    expect(active()).toBe("Talks");
    key("ArrowRight");
    expect(active()).toBe("2024");
    key("ArrowDown");
    expect(active()).toBe("2025");
    expect(onChange).not.toHaveBeenCalled();
    key("Enter");
    expect(onChange).toHaveBeenCalledWith("Talks/2025");
    key("ArrowLeft");
    expect(active()).toBe("Talks");
    key("ArrowLeft");
    expect(row("Talks").getAttribute("aria-expanded")).toBe("false");
    key("ArrowUp");
    expect(active()).toBe("Notes");
    key("Home");
    expect(active()).toBe("Library");
  });
});

describe("search", () => {
  it("lists matches with their parent, and shows the pick in the tree once cleared", () => {
    const onChange = vi.fn();
    const onSearch = vi.fn();
    render(<Harness onChange={onChange} onSearch={onSearch} />);
    search("spr");
    expect(onSearch).toHaveBeenCalled();
    expect(names()).toEqual(["Spring"]);
    expect(within(row("Spring")).getByText("Library / Talks / 2024")).toBeTruthy();
    fireEvent.click(row("Spring"));
    expect(onChange).toHaveBeenCalledWith("Talks/2024/Spring");
    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect(row("Spring").getAttribute("aria-selected")).toBe("true");
    expect(row("Notes")).toBeTruthy();
  });

  it("does not scroll by itself while results are arriving", () => {
    const scrollTo = vi.spyOn(HTMLElement.prototype, "scrollTo");
    const many = Array.from({ length: 200 }, (_, i) => `x/Part ${i + 1}0`);
    const { rerender } = render(<Harness folders={folderMap("", many)} all={many} looking />);
    search("part");
    scrollTo.mockClear();
    const more = [...many, "Part"];
    rerender(<Harness folders={folderMap("", more)} all={more} looking />);
    expect(names()[0]).toBe("Part");
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it("goes back to the chosen folder when cleared, even in a folder since closed", () => {
    render(
      <Harness chosen="Talks/2024/Spring" blocked={(p) => (p === "Notes" ? "No" : undefined)} />,
    );
    fireEvent.click(within(row("Talks")).getByTestId("folder-toggle"));
    expect(screen.queryByRole("treeitem", { name: "Spring" })).toBeNull();
    search("notes");
    fireEvent.click(row("Notes"));
    search("");
    expect(row("Spring").getAttribute("aria-selected")).toBe("true");
    expect(active()).toBe("Spring");
  });

  it("tells screen readers where a row is in its list, drawn or not", () => {
    const many = Array.from({ length: 5000 }, (_, i) => `Part ${i + 1}`);
    render(<Harness folders={folderMap("", many)} all={many} />);
    const place = (name: string) =>
      ["aria-posinset", "aria-setsize"].map((a) => row(name).getAttribute(a));
    expect(place("Library")).toEqual(["1", "1"]);
    expect(place("Part 2")).toEqual(["2", "5000"]);
    search("part 4999");
    expect(place("Part 4999")).toEqual(["1", "1"]);
  });

  it("moves into the results with the arrow key", () => {
    render(<Harness />);
    search("202");
    fireEvent.keyDown(screen.getByRole("searchbox"), { key: "ArrowDown" });
    expect(document.activeElement).toBe(screen.getByRole("tree"));
    expect(active()).toBe("2024");
  });

  it("does not claim there is no match while folders are still arriving", () => {
    const { rerender } = render(<Harness looking />);
    search("zzz");
    expect(screen.getByText("Still looking… 5 folders so far")).toBeTruthy();
    expect(screen.queryByText("No folders match")).toBeNull();
    rerender(<Harness looking={false} />);
    expect(screen.getByText("No folders match")).toBeTruthy();
  });

  it("goes to a typed path on Enter, but not while text is being composed", () => {
    const onPath = vi.fn();
    const onSearch = vi.fn();
    render(<Harness onPath={onPath} onSearch={onSearch} />);
    search("/media/x ");
    const box = screen.getByRole("searchbox");
    fireEvent.keyDown(box, { key: "Enter", keyCode: 229 });
    expect(onPath).not.toHaveBeenCalled();
    fireEvent.keyDown(box, { key: "Enter", keyCode: 13 });
    expect(onPath).toHaveBeenCalledWith("/media/x");
    expect(onSearch).not.toHaveBeenCalled();
  });

  it("does not submit a form it sits in", () => {
    const onSubmit = vi.fn((e: { preventDefault: () => void }) => e.preventDefault());
    render(
      <form onSubmit={onSubmit}>
        <Harness />
      </form>,
    );
    search("talks");
    const sent = fireEvent.keyDown(screen.getByRole("searchbox"), { key: "Enter", keyCode: 13 });
    expect(sent).toBe(false);
  });
});

it("keeps real names out of the page when they are hidden", () => {
  render(
    <Harness chosen="Talks/2024" nameOf={() => "Redacted folder"} topName="Redacted folder" />,
  );
  expect(document.body.textContent).not.toMatch(/Talks|2024|Notes/);
  search("spr");
  expect(screen.getAllByRole("treeitem")).toHaveLength(1);
  expect(document.body.innerHTML).not.toMatch(/Talks|2024|Spring/);
});
