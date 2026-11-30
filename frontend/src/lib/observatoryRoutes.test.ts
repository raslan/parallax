import { describe, expect, it } from "vitest";
import { folderHref, observatoryHref } from "./observatoryRoutes";

describe("folderHref", () => {
  it("always carries the library id, even for the top folder", () => {
    expect(folderHref("", 3)).toBe("/observatory/folders?root=3");
    // Audio's top is explicit (`path=`): without it the page would open in the audio start.
    expect(folderHref("", 3, true)).toBe("/observatory/audio?root=3&path=");
  });

  it("encodes the path after the root", () => {
    expect(folderHref("Travel/Japan 2023", 2)).toBe(
      "/observatory/folders?root=2&path=Travel%2FJapan%202023",
    );
    expect(folderHref("a#b", 1, true)).toBe("/observatory/audio?root=1&path=a%23b");
  });

  it("leaves the root out only while no library is chosen", () => {
    expect(folderHref("x", null)).toBe("/observatory/folders?path=x");
    expect(folderHref("", null)).toBe("/observatory/folders");
  });
});

describe("observatoryHref", () => {
  it("names each section with the library id", () => {
    expect(observatoryHref(4, "library")).toBe("/observatory?root=4");
    expect(observatoryHref(4, "folders")).toBe("/observatory/folders?root=4");
    expect(observatoryHref(4, "audio")).toBe("/observatory/audio?root=4");
    expect(observatoryHref(4, "settings")).toBe("/observatory/settings");
  });

  it("is the bare page without a library", () => {
    expect(observatoryHref(null, "library")).toBe("/observatory");
    expect(observatoryHref(null, "folders")).toBe("/observatory/folders");
    expect(observatoryHref(null, "settings")).toBe("/observatory/settings");
  });
});
