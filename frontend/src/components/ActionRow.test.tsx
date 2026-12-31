// @vitest-environment jsdom
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

const media = vi.hoisted(() => ({ desktop: true }));
vi.mock("@/hooks/useMediaQuery", () => ({
  useMediaQuery: (q: string) => (q.includes("min-width") ? media.desktop : false),
}));

import { ActionRow } from "@/components/ActionRow";
import { FileGridCard, FileListRow } from "@/components/FileSelectGrid";
import { useListSelection } from "@/hooks/useSelection";
import { useSelectMode } from "@/hooks/useSelectMode";

const FILES = [1, 2, 3].map((id) => ({
  id,
  filename: `f${id}.mp4`,
  path: `/f${id}.mp4`,
  size: 1024,
}));

function Page({
  list = false,
  onPlay = () => {},
  hiddenOptions = false,
  files = FILES,
}: {
  list?: boolean;
  onPlay?: (id: number) => void;
  hiddenOptions?: boolean;
  files?: typeof FILES;
}) {
  const selection = useListSelection(files);
  const mode = useSelectMode(selection);
  const [ran, setRan] = useState<number[]>([]);
  const File = list ? FileListRow : FileGridCard;
  return (
    <>
      <ActionRow
        count={selection.selected.size}
        bytes={selection.selected.size * 1024}
        summary={<span>half the size</span>}
        selecting={mode.selecting}
        onStart={mode.start}
        onStop={mode.stop}
        onAll={() => mode.pick(selection.orderedIds)}
        onNone={selection.selectNone}
        onInvert={() => mode.pick(selection.orderedIds.filter((id) => !selection.selected.has(id)))}
        allDisabled={selection.selected.size === files.length}
        options={{
          value: "HEVC",
          onOpen: () => {},
          hidden: hiddenOptions,
        }}
      >
        <button
          disabled={selection.selected.size === 0}
          onClick={() => setRan([...selection.selected])}
        >
          Run
        </button>
      </ActionRow>
      <input aria-label="A field" />
      <p data-testid="ran">{ran.join(",")}</p>
      {files.map((f) => (
        <File
          key={f.id}
          file={f}
          selected={selection.selected.has(f.id)}
          selecting={mode.selecting}
          onToggle={() => mode.toggle(f.id)}
          onPlay={() => onPlay(f.id)}
        />
      ))}
    </>
  );
}
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const gone = (name: string | RegExp) => expect(screen.queryByRole("button", { name })).toBeNull();
const file = (n: number) => screen.getByTitle(new RegExp(`f${n}.mp4$`));

afterEach(() => {
  cleanup();
  media.desktop = true;
  vi.useRealTimers();
});

describe.each([
  ["cards", false],
  ["rows", true],
])("select mode on %s", (_, list) => {
  it("a click opens a file, and selects it only while selecting", () => {
    const onPlay = vi.fn();
    render(<Page list={list} onPlay={onPlay} />);
    fireEvent.click(file(1));
    expect(onPlay).toHaveBeenCalledWith(1);
    fireEvent.click(button("Select"));
    fireEvent.click(file(2));
    expect(onPlay).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("status").textContent).toContain("1 selected · 1.0\u00a0KB");
  });

  it("holding a finger on a file selects it, and lifting it does not open the file", () => {
    vi.useFakeTimers();
    const onPlay = vi.fn();
    render(<Page list={list} onPlay={onPlay} />);
    fireEvent.pointerDown(file(2), { pointerType: "touch", clientX: 5, clientY: 5 });
    act(() => void vi.advanceTimersByTime(500));
    expect(screen.getByRole("status").textContent).toContain("1 selected");
    fireEvent.pointerUp(file(2), { pointerType: "touch" });
    fireEvent.click(file(2));
    expect(onPlay).not.toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toContain("1 selected");
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("a finger that moves is scrolling, and a mouse held down does nothing", () => {
    vi.useFakeTimers();
    render(<Page list={list} />);
    fireEvent.pointerDown(file(2), { pointerType: "touch", clientX: 5, clientY: 5 });
    fireEvent.pointerMove(file(2), { pointerType: "touch", clientX: 5, clientY: 40 });
    act(() => void vi.advanceTimersByTime(500));
    fireEvent.pointerDown(file(3), { pointerType: "mouse" });
    act(() => void vi.advanceTimersByTime(500));
    gone("Cancel");
  });

  it("keeps the ⋯ menu's button in both states", () => {
    render(<Page list={list} />);
    expect(screen.getAllByRole("button", { name: "More actions" })).toHaveLength(3);
    fireEvent.click(button("Select"));
    expect(screen.getAllByRole("button", { name: "More actions" })).toHaveLength(3);
  });
});

describe("ActionRow", () => {
  it("runs only what is selected, and nothing when nothing is", () => {
    render(<Page />);
    expect(button("Run").hasAttribute("disabled")).toBe(true);
    fireEvent.click(button("Select f3.mp4"));
    fireEvent.click(button("Run"));
    expect(screen.getByTestId("ran").textContent).toBe("3");
  });

  it("All, Invert and None change the picks and stay in the mode", () => {
    render(<Page />);
    gone("All");
    fireEvent.click(button("Select"));
    fireEvent.click(button("All"));
    expect(screen.getByRole("status").textContent).toContain("3 selected");
    expect(button("All").hasAttribute("disabled")).toBe(true);
    fireEvent.click(button("Select f1.mp4"));
    fireEvent.click(button("Invert"));
    expect(button("Select f1.mp4").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("status").textContent).toContain("1 selected");
    fireEvent.click(button("None"));
    expect(screen.getByRole("status").textContent).toContain("0 selected");
    expect(button("None").hasAttribute("disabled")).toBe(true);
    expect(button("Cancel")).toBeTruthy();
  });

  it("stays in the mode when a filter hides the last pick", () => {
    const view = render(<Page />);
    fireEvent.click(button("Select f1.mp4"));
    view.rerender(<Page files={FILES.slice(1)} />);
    expect(screen.getByRole("status").textContent).toContain("0 selected");
  });

  it("shows the ways of picking and the count only while selecting", () => {
    render(<Page />);
    expect(screen.queryByRole("group", { name: "Selection" })).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
    fireEvent.click(button("Select"));
    expect(
      within(screen.getByRole("group", { name: "Selection" })).getByRole("status"),
    ).toBeTruthy();
    fireEvent.click(button("Cancel"));
    expect(screen.queryByRole("group", { name: "Selection" })).toBeNull();
  });

  it("Cancel and Escape end the mode and clear the picks", () => {
    render(<Page />);
    for (const end of [
      () => fireEvent.click(button("Cancel")),
      () => fireEvent.keyDown(document.body, { key: "Escape" }),
    ]) {
      fireEvent.click(button("Select f1.mp4"));
      end();
      gone("Cancel");
      expect(button("Select f1.mp4").getAttribute("aria-pressed")).toBe("false");
    }
  });

  it("Escape belongs to a field or an open menu first", () => {
    render(<Page />);
    fireEvent.click(button("Select f1.mp4"));
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Escape" });
    expect(button("Cancel")).toBeTruthy();
    const menu = document.createElement("div");
    menu.setAttribute("role", "menu");
    document.body.append(menu);
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(button("Cancel")).toBeTruthy();
    menu.remove();
  });

  it("hides the options button while the drawer is open", () => {
    const view = render(<Page />);
    fireEvent.click(button("Select f1.mp4"));
    expect(button(/^Options\s*HEVC$/)).toBeTruthy();
    expect(screen.getByText("half the size")).toBeTruthy();
    view.rerender(<Page hiddenOptions />);
    gone(/^Options\s*HEVC$/);
  });

  it("on a phone starts with Select alone, and has every control once selecting", () => {
    media.desktop = false;
    render(<Page />);
    gone("All");
    expect(button(/^Options\s*HEVC$/)).toBeTruthy();
    expect(button("Run")).toBeTruthy();
    fireEvent.click(button("Select"));
    for (const name of ["All", "None", "Invert", "Cancel"]) expect(button(name)).toBeTruthy();
  });

  it("has no Select button where picking has no mode, and says what the page says", () => {
    const onSuggested = vi.fn();
    const row = (selecting: boolean) => (
      <ActionRow
        count={2}
        selecting={selecting}
        onNone={() => {}}
        onSuggested={onSuggested}
        status="3 groups"
      />
    );
    const view = render(row(true));
    for (const name of ["Select", "Cancel", "All"]) gone(name);
    fireEvent.click(button("Suggested"));
    expect(onSuggested).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("status").textContent).toBe("3 groups");
    view.rerender(row(false));
    expect(screen.queryByRole("group", { name: "Selection" })).toBeNull();
  });

  it.each([true, false])(
    "keeps the hidden row's room, so files stay put (desktop: %s)",
    (desktop) => {
      media.desktop = desktop;
      const row = (selecting: boolean) => (
        <ActionRow count={0} selecting={selecting} onStart={() => {}} onAll={() => {}} />
      );
      const view = render(row(false));
      gone("All");
      const kept = screen.getByLabelText("Selection");
      expect(kept.style.visibility).toBe("hidden");
      view.rerender(row(true));
      expect(screen.getByRole("group", { name: "Selection" })).toBe(kept);
      expect(button("All")).toBeTruthy();
    },
  );

  it("on a phone can keep its strip for selecting", () => {
    media.desktop = false;
    const row = (selecting: boolean) => (
      <ActionRow count={0} selecting={selecting} stripWhileSelecting>
        <button>Delete</button>
      </ActionRow>
    );
    const view = render(row(false));
    gone("Delete");
    view.rerender(row(true));
    expect(button("Delete")).toBeTruthy();
  });
});
