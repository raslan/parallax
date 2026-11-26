import { describe, expect, it } from "vitest";
import { coverColor, coverStyle } from "./observatoryMedia";

describe("coverColor", () => {
  it.each(["#e11d48", "#E11D48", "#000000"])("accepts the hex %s", (hex) => {
    expect(coverColor(hex)).toBe(hex);
  });

  it.each([null, "", "rose", "#fff", "#12345", "#1234567", "#gg0000", "red; x: y", "url(#a)"])(
    "falls back for %j",
    (junk) => {
      expect(coverColor(junk)).toBeUndefined();
    },
  );
});

describe("coverStyle", () => {
  it("sets --ob-cover from a valid hex", () => {
    expect(coverStyle("#336699")).toEqual({ "--ob-cover": "#336699" });
  });

  it("is empty when there is no usable colour, so the glow keeps the accent", () => {
    expect(coverStyle(null)).toEqual({});
    expect(coverStyle("nope")).toEqual({});
  });
});
