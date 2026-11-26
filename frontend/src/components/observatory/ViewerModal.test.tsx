// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { useEffect, useState } from "react";
import type { ObsEntry } from "@/types/observatory";

vi.mock("@/components/VideoJsPlayer", () => ({ default: () => <div data-testid="player" /> }));

import { ViewerModal } from "./ViewerModal";
import { useMediaFocus } from "@/hooks/observatory/useMediaFocus";

const mk = (relPath: string, kind: ObsEntry["kind"]): ObsEntry => ({
  relPath,
  name: relPath,
  kind,
  size: 1,
  mtime: 1,
  width: 100,
  height: 100,
  duration: kind === "video" ? 5 : null,
  orientation: null,
  takenAt: null,
  missing: false,
  favorite: false,
});

const entries = [mk("a.jpg", "image"), mk("b.mp4", "video"), mk("c.jpg", "image")];

beforeEach(() => {
  Element.prototype.scrollIntoView = () => {};
});
afterEach(cleanup);

function Harness({ start }: { start: number }) {
  const [index, setIndex] = useState<number | null>(start);
  return (
    <>
      {entries.map((e) => (
        <button key={e.relPath} data-ob-entry={e.relPath}>
          thumb {e.relPath}
        </button>
      ))}
      {index !== null && (
        <ViewerModal
          entries={entries}
          index={index}
          onIndexChange={setIndex}
          onClose={() => setIndex(null)}
        />
      )}
    </>
  );
}

describe("ViewerModal", () => {
  it("shows the position and steps through photos and videos together", async () => {
    render(<Harness start={1} />);
    expect(screen.getByText("2 of 3")).toBeTruthy();
    expect(await screen.findByTestId("player")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByText("3 of 3")).toBeTruthy();
    expect(screen.getByRole("img", { name: "c.jpg" })).toBeTruthy();
  });

  it("next from the last video lands on a photo", () => {
    render(<Harness start={1} />);
    fireEvent.keyDown(document, { key: "ArrowRight" });
    expect(screen.getByText("3 of 3")).toBeTruthy();
    expect(screen.queryByTestId("player")).toBeNull();
  });

  it("arrow keys stop at the ends", () => {
    render(<Harness start={0} />);
    fireEvent.keyDown(document, { key: "ArrowLeft" });
    expect(screen.getByText("1 of 3")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Previous" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it("Escape closes and returns focus to the thumbnail", async () => {
    render(<Harness start={2} />);
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "thumb c.jpg" }));
  });

  it("opening a video claims video focus (pausing audio)", async () => {
    const pause = vi.fn();
    function Probe() {
      const { registerPause } = useMediaFocus();
      useEffect(() => registerPause("audio", pause), [registerPause]);
      return null;
    }
    render(
      <>
        <Probe />
        <Harness start={1} />
      </>,
    );
    await waitFor(() => expect(pause).toHaveBeenCalled());
  });

  it("windows the filmstrip for a large folder", () => {
    const big = Array.from({ length: 7000 }, (_, i) => mk(`p${i}.jpg`, "image"));
    render(<ViewerModal entries={big} index={3500} onIndexChange={() => {}} onClose={() => {}} />);
    expect(screen.getByText("3501 of 7000")).toBeTruthy();
    expect(screen.getAllByTestId("filmstrip-thumb").length).toBeLessThan(60);
  });
});
