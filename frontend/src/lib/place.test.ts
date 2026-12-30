// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { SECTIONS } from "@/components/layout/nav-config";
import {
  patchSection,
  readPlace,
  readSectionPlace,
  reloadPlace,
  rememberFolder,
  SHELL_PAGES,
  withPlace,
} from "@/lib/place";

const reload = () => reloadPlace();

afterEach(() => vi.restoreAllMocks());

describe("withPlace", () => {
  it("adds the open folder to shell links only", () => {
    expect(withPlace("/compress")).toBe("/compress");
    rememberFolder(3, "Trips/2024 & more");
    expect(withPlace("/compress")).toBe("/compress?lib=3&path=Trips%2F2024+%26+more");
    expect(withPlace("/image-duplicates")).toContain("lib=3");
    for (const other of ["/organize", "/jobs", "/originals", "/audio-controls"])
      expect(withPlace(other)).toBe(other);
  });

  it("knows every page of the media sections except Originals", () => {
    const pages = SECTIONS.filter((s) => s.id !== "tools")
      .flatMap((s) => s.items.map((i) => i.to))
      .filter((to) => !to.endsWith("originals"));
    expect([...SHELL_PAGES].sort()).toEqual(pages.sort());
  });
});

describe("the kept place", () => {
  it("survives a reload", () => {
    rememberFolder(3, "a");
    patchSection("video", { search: "cat", sortKey: "size", sortDir: "desc" });
    reload();
    expect(readPlace()).toMatchObject({ lib: 3, path: "a" });
    expect(readSectionPlace("video")).toMatchObject({ search: "cat", sortKey: "size" });
    expect(readSectionPlace("image").search).toBe("");
  });

  it("clears every section's name search when another folder opens, not its filters", () => {
    const clause = {
      id: "1",
      fieldKey: "size",
      operator: "gt" as const,
      value: 1,
      joinToNext: "AND" as const,
    };
    rememberFolder(3, "a");
    patchSection("video", { search: "cat", clauses: [clause] });
    rememberFolder(3, "a");
    expect(readSectionPlace("video").search).toBe("cat");
    rememberFolder(3, "b");
    expect(readSectionPlace("video")).toMatchObject({ search: "", clauses: [clause] });
  });

  it("survives storage that is broken or unavailable", () => {
    for (const junk of ["{", "null", "7", '{"sections":{"video":{"clauses":"x","search":4}}}']) {
      sessionStorage.setItem("parallax-place", junk);
      reload();
      expect(readPlace().lib).toBeNull();
      expect(readSectionPlace("video")).toMatchObject({ clauses: [], search: "" });
    }
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("denied");
    });
    rememberFolder(5, "c");
    expect(readPlace().lib).toBe(5);
  });
});
