// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { Thumb } from "./Thumb";

afterEach(cleanup);

describe("Thumb", () => {
  it("lazy-loads with intrinsic size from the aspect", () => {
    const { container } = render(<Thumb src="/t.webp" aspect={2} />);
    const img = container.querySelector("img")!;
    expect(img.getAttribute("loading")).toBe("lazy");
    expect(img.getAttribute("decoding")).toBe("async");
    expect([img.width, img.height]).toEqual([480, 240]);
  });

  it("renders nothing after a load error so the tint shows", () => {
    const { container } = render(<Thumb src="/t.webp" />);
    fireEvent.error(container.querySelector("img")!);
    expect(container.querySelector("img")).toBeNull();
  });

  it("tries again for a new source", () => {
    const { container, rerender } = render(<Thumb src="/a.webp" />);
    fireEvent.error(container.querySelector("img")!);
    rerender(<Thumb src="/b.webp" />);
    expect(container.querySelector("img")?.getAttribute("src")).toBe("/b.webp");
  });
});
