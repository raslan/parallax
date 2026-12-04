// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import {
  FileGridCard,
  FileListHeader,
  FileListRow,
  FileRowName,
} from "@/components/FileSelectGrid";

const file = {
  id: 7,
  path: "/m/a.mkv",
  filename: "a.mkv",
  codec_name: "hevc",
  duration: 65,
  size: 2048,
  scanned_at: null,
};

afterEach(cleanup);

describe("FileGridCard", () => {
  it("renders the default thumbnail, meta row and preview button", () => {
    const { container } = render(
      <FileGridCard file={file} selected={false} onToggle={vi.fn()} onPlay={vi.fn()} />,
    );
    expect(container.querySelector("img")).toBeTruthy();
    expect(screen.getByText("hevc")).toBeTruthy();
    expect(screen.getByText("1:05")).toBeTruthy();
    expect(screen.getByTitle("Preview")).toBeTruthy();
  });

  it("swaps in a custom thumbnail and footer", () => {
    const { container } = render(
      <FileGridCard
        file={file}
        selected={false}
        onToggle={vi.fn()}
        onPlay={vi.fn()}
        thumbnail={<span>custom thumb</span>}
        footer={<span>custom footer</span>}
      />,
    );
    expect(screen.getByText("custom thumb")).toBeTruthy();
    expect(screen.getByText("custom footer")).toBeTruthy();
    expect(container.querySelector("img")).toBeNull();
    expect(screen.queryByText("hevc")).toBeNull();
  });

  it("gives the select mark an accessible name from the file", () => {
    const onToggle = vi.fn();
    render(<FileGridCard file={file} selected={false} onToggle={onToggle} onPlay={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Select a.mkv" }));
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it("hides the preview button when not playable", () => {
    render(
      <FileGridCard
        file={file}
        selected={false}
        onToggle={vi.fn()}
        onPlay={vi.fn()}
        playable={false}
      />,
    );
    expect(screen.queryByTitle("Preview")).toBeNull();
  });

  it("toggles on a body click and previews on the play button only", () => {
    const onToggle = vi.fn();
    const onPlay = vi.fn();
    render(
      <FileGridCard
        file={file}
        selected={false}
        onToggle={onToggle}
        onPlay={onPlay}
        className="extra-class"
      />,
    );
    fireEvent.click(screen.getByText("a.mkv"));
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(onPlay).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTitle("Preview"));
    expect(onPlay).toHaveBeenCalledTimes(1);
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(document.querySelector(".extra-class")).toBeTruthy();
  });

  it("has no select mark and ignores body clicks when not selectable", () => {
    const onToggle = vi.fn();
    const { container } = render(
      <FileGridCard
        file={file}
        selected={false}
        onToggle={onToggle}
        onPlay={vi.fn()}
        selectable={false}
        playable={false}
      />,
    );
    fireEvent.click(screen.getByText("a.mkv"));
    expect(onToggle).not.toHaveBeenCalled();
    // Only the "More actions" trigger remains.
    expect(container.querySelectorAll("button")).toHaveLength(1);
  });

  it("only looks clickable when selectable", () => {
    const { container, rerender } = render(
      <FileGridCard file={file} selected={false} onToggle={vi.fn()} onPlay={vi.fn()} />,
    );
    const card = () => container.firstElementChild as HTMLElement;
    expect(card().className).toContain("cursor-pointer");
    expect(card().className).toContain("hover:ring-1");
    rerender(
      <FileGridCard
        file={file}
        selected={false}
        onToggle={vi.fn()}
        onPlay={vi.fn()}
        selectable={false}
      />,
    );
    expect(card().className).not.toContain("cursor-pointer");
    expect(card().className).not.toContain("hover:ring");
  });

  it("drops Play from the ⋯ menu when not playable but keeps Copy path", async () => {
    render(
      <FileGridCard
        file={file}
        selected={false}
        onToggle={vi.fn()}
        onPlay={vi.fn()}
        playable={false}
      />,
    );
    await openMoreMenu();
    expect(screen.getByRole("menuitem", { name: "Copy path" })).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: "Play" })).toBeNull();
  });
});

/** Radix opens the dropdown on a keyboard Enter on its trigger (pointer events are flaky in jsdom). */
async function openMoreMenu() {
  const trigger = screen.getByRole("button", { name: "More actions" });
  fireEvent.keyDown(trigger, { key: "Enter" });
  await screen.findByRole("menu");
}

describe("FileListRow", () => {
  it("renders the thumbnail as a play button by default", () => {
    const onPlay = vi.fn();
    render(<FileListRow file={file} selected={false} onToggle={vi.fn()} onPlay={onPlay} />);
    fireEvent.click(screen.getByTitle("Play"));
    expect(onPlay).toHaveBeenCalledTimes(1);
  });

  it("has no play affordance when not playable", () => {
    const onPlay = vi.fn();
    const onToggle = vi.fn();
    render(
      <FileListRow
        file={file}
        selected={false}
        onToggle={onToggle}
        onPlay={onPlay}
        playable={false}
        thumbnail={<span>thumb</span>}
      />,
    );
    expect(screen.queryByTitle("Play")).toBeNull();
    fireEvent.click(screen.getByText("thumb"));
    expect(onPlay).not.toHaveBeenCalled();
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it("drops Play from the ⋯ menu when not playable but keeps Copy path", async () => {
    render(
      <FileListRow
        file={file}
        selected={false}
        onToggle={vi.fn()}
        onPlay={vi.fn()}
        playable={false}
      />,
    );
    await openMoreMenu();
    expect(screen.getByRole("menuitem", { name: "Copy path" })).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: "Play" })).toBeNull();
  });

  it("lists Play and Copy path in the ⋯ menu when playable", async () => {
    render(<FileListRow file={file} selected={false} onToggle={vi.fn()} onPlay={vi.fn()} />);
    await openMoreMenu();
    expect(screen.getByRole("menuitem", { name: "Play" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "Copy path" })).toBeTruthy();
  });
});

describe("FileListRow name", () => {
  it("shows a caller's name cell in place of the filename, and can be a table row", () => {
    render(
      <FileListRow
        role="row"
        file={file}
        selected={false}
        onToggle={vi.fn()}
        onPlay={vi.fn()}
        name={<FileRowName filename={file.filename} path={file.path} />}
      />,
    );
    const row = screen.getByRole("row");
    expect(row.textContent).toContain("a.mkv/m/a.mkv");
    expect(screen.getAllByText("a.mkv")).toHaveLength(1);
    expect(screen.getByRole("cell").textContent).toBe("a.mkv/m/a.mkv");
  });
});

describe("file list layout", () => {
  // A list separates its rows with a line and drops it under the last; a card row keeps all four.
  it("frames a bordered row on every side, even as the last one", () => {
    const { container } = render(
      <FileListRow file={file} bordered selected={false} onToggle={vi.fn()} onPlay={vi.fn()} />,
    );
    const wrapper = container.getElementsByClassName("@container/filelist")[0];
    expect(wrapper?.classList).not.toContain("last:*:border-0");
    expect(wrapper?.firstElementChild?.classList).toContain("border");
    expect(wrapper?.firstElementChild?.classList).not.toContain("border-b");
  });

  it("divides plain rows and drops the line under the last", () => {
    const { container } = render(
      <FileListRow file={file} selected={false} onToggle={vi.fn()} onPlay={vi.fn()} />,
    );
    const wrapper = container.getElementsByClassName("@container/filelist")[0];
    expect(wrapper?.classList).toContain("last:*:border-0");
    expect(wrapper?.firstElementChild?.classList).toContain("border-b");
  });

  // The ⋯ button is always there on touch, so the row keeps its right edge clear of the columns,
  // and the header keeps the same edge to stay over them.
  it("keeps the touch menu off the last column, in the row and the header alike", () => {
    const { container } = render(
      <>
        <FileListHeader>
          <span>Filename</span>
        </FileListHeader>
        <FileListRow file={file} selected={false} onToggle={vi.fn()} onPlay={vi.fn()} />
      </>,
    );
    for (const box of container.getElementsByClassName("@container/filelist")) {
      expect(box.firstElementChild?.classList).toContain("touch:pr-10");
    }
  });

  // `stacked:` asks the width of the list, which only an ancestor can answer.
  it("measures each row and the header against the list's width", () => {
    const { container } = render(
      <>
        <FileListHeader className="header">
          <span>Filename</span>
        </FileListHeader>
        <FileListRow file={file} selected={false} onToggle={vi.fn()} onPlay={vi.fn()} />
      </>,
    );
    const containers = container.getElementsByClassName("@container/filelist");
    expect(containers).toHaveLength(2);
    expect(containers[0]?.firstElementChild?.classList).toContain("header");
    expect(containers[1]?.firstElementChild?.textContent).toContain("a.mkv");
  });

  // Same columns as a row, so a stacked header starts where the names it heads do.
  it("heads the checkbox and thumbnail columns, then the cells as one block", () => {
    render(
      <FileListHeader className="header">
        <span>Filename</span>
        <span>Codec</span>
      </FileListHeader>,
    );
    const cells = screen.getByText("Filename").parentElement;
    const header = cells?.parentElement;
    expect(header?.classList).toContain("header");
    expect(header?.children).toHaveLength(3);
    expect(header?.lastElementChild).toBe(cells);
  });
});
