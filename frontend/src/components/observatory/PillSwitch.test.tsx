// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { PillSwitch } from "./PillSwitch";

afterEach(cleanup);

describe("PillSwitch", () => {
  it("sizes to its options instead of stretching across the page", () => {
    render(
      <PillSwitch
        label="Browse or Favorites"
        value="browse"
        onChange={() => {}}
        options={[
          { id: "browse", label: "Browse" },
          { id: "favorites", label: "Favorites" },
        ]}
      />,
    );
    const group = screen.getByRole("radiogroup", { name: "Browse or Favorites" });
    expect(group.className).toContain("inline-flex");
  });
});
