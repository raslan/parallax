import { describe, expect, it } from "vitest";
import { folderColumns } from "./observatoryGrid";

describe("folderColumns", () => {
  it("keeps two small cards in a row however narrow the screen is", () => {
    // Half the row less half the 1rem gap, so two always fit.
    expect(folderColumns("s")).toBe(
      "repeat(auto-fill, minmax(min(260px, (100% - 1rem) / 2), 1fr))",
    );
  });

  it("lets the bigger sizes take the whole of a narrow screen", () => {
    expect(folderColumns("m")).toBe("repeat(auto-fill, minmax(min(340px, 100%), 1fr))");
    expect(folderColumns("xl")).toBe("repeat(auto-fill, minmax(min(600px, 100%), 1fr))");
  });
});
