import { describe, expect, it } from "vitest";
import { observatoryTab, observatoryTabs } from "./observatory-nav";

describe("observatoryTabs", () => {
  it("orders Library, Folders, Audio, each naming the library", () => {
    const tabs = observatoryTabs(4);
    expect(tabs.map((t) => t.id)).toEqual(["library", "folders", "audio"]);
    expect(tabs.map((t) => t.label)).toEqual(["Library", "Folders", "Audio"]);
    expect(tabs.map((t) => t.to)).toEqual([
      "/observatory?root=4",
      "/observatory/folders?root=4",
      "/observatory/audio?root=4",
    ]);
  });
});

describe("observatoryTab", () => {
  it("maps the folders page, and everything under it, to Folders", () => {
    expect(observatoryTab("/observatory/folders")).toBe("folders");
    expect(observatoryTab("/observatory/folders/x/y")).toBe("folders");
  });

  it("maps the audio page, and everything under it, to Audio", () => {
    expect(observatoryTab("/observatory/audio")).toBe("audio");
    expect(observatoryTab("/observatory/audio/x")).toBe("audio");
  });

  it("maps the landing and every other page under Observatory to Library", () => {
    expect(observatoryTab("/observatory")).toBe("library");
    expect(observatoryTab("/observatory/settings")).toBe("library");
  });
});
