// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useDropHiddenPicks, useSelection } from "./useSelection";

function setup(initial: number[]) {
  return renderHook(
    ({ visible }) => {
      const sel = useSelection();
      useDropHiddenPicks(sel.setSelected, visible);
      return sel;
    },
    { initialProps: { visible: initial } },
  );
}

describe("useDropHiddenPicks", () => {
  it("deselects a pick once it stops being visible, and does not bring it back", () => {
    const { result, rerender } = setup([1, 2, 3]);
    act(() => result.current.selectAll([1, 2, 3]));
    rerender({ visible: [1, 2] });
    expect([...result.current.selected]).toEqual([1, 2]);
    rerender({ visible: [1, 2, 3] });
    expect([...result.current.selected]).toEqual([1, 2]);
  });
});
