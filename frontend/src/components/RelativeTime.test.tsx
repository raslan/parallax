// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RelativeTime } from "@/components/RelativeTime";
import { parseServerDate } from "@/lib/format";

vi.mock("@/hooks/useMediaQuery", () => ({
  useMediaQuery: (q: string) => q === "(hover: none)",
}));

afterEach(cleanup);

const ISO = "2026-01-02T10:00:00";
const exact = () => parseServerDate(ISO)!.toLocaleString();

describe("RelativeTime on a screen without hover", () => {
  it("shows the exact time on a tap", () => {
    const { container } = render(<RelativeTime iso={ISO} />);
    expect(screen.queryByText(exact())).toBeNull();
    fireEvent.click(container.querySelector("time")!);
    expect(screen.getByText(exact())).toBeDefined();
  });

  it("leaves the tap to the row or button it is part of", () => {
    const outer = vi.fn();
    const { container } = render(
      <button type="button" onClick={outer}>
        <RelativeTime iso={ISO} inControl />
      </button>,
    );
    fireEvent.click(container.querySelector("time")!);
    expect(outer).toHaveBeenCalled();
    expect(screen.queryByText(exact())).toBeNull();
  });
});
