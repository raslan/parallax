import { describe, it, expect } from "vitest";
import {
  routeToTab,
  routeLabel,
  filterSectionItems,
  groupedItems,
  SECTIONS,
  sectionItemsById,
} from "./nav-config";

const byId = (id: string) => SECTIONS.find((s) => s.id === id)!;

describe("routeLabel", () => {
  it("labels a page with its section so twins are distinguishable", () => {
    expect(routeLabel("/files")).toBe("Files · Videos");
    expect(routeLabel("/audio-files")).toBe("Files · Audio");
  });
  it("labels Jobs and Settings", () => {
    expect(routeLabel("/jobs")).toBe("Jobs");
    expect(routeLabel("/settings")).toBe("Settings");
  });
  it("gives no label to a route outside the nav", () => {
    expect(routeLabel("/not-a-page")).toBeNull();
  });
  it("labels Galleries, which sits in the Tools section", () => {
    expect(routeLabel("/galleries")).toBe("Galleries · Tools");
    expect(routeToTab("/galleries")).toBe("tools");
  });
});

describe("filterSectionItems", () => {
  it("collapses the videos section to just Files when there are no video libraries", () => {
    const items = filterSectionItems(byId("videos"), false, true);
    expect(items.map((i) => i.label)).toEqual(["Files"]);
  });

  it("collapses the images section to just Images when there are no image libraries", () => {
    const items = filterSectionItems(byId("images"), true, false);
    expect(items.map((i) => i.label)).toEqual(["Images"]);
  });

  it("returns the full list once a library of that type exists", () => {
    expect(filterSectionItems(byId("videos"), true, false)).toEqual(byId("videos").items);
    expect(filterSectionItems(byId("images"), false, true)).toEqual(byId("images").items);
  });

  it("never touches the tools section", () => {
    expect(filterSectionItems(byId("tools"), false, false)).toEqual(byId("tools").items);
  });

  it("collapses the audio section to just Files when there are no audio libraries", () => {
    const items = filterSectionItems(byId("audio"), true, true, false);
    expect(items.map((i) => i.label)).toEqual(["Files"]);
  });

  it("returns the full audio list once an audio library exists", () => {
    expect(filterSectionItems(byId("audio"), true, true, true)).toEqual(byId("audio").items);
  });
});

describe("routeToTab", () => {
  it("maps every section item route to its section id", () => {
    for (const section of SECTIONS) {
      for (const item of section.items) {
        expect(routeToTab(item.to)).toBe(section.id);
      }
    }
  });

  it("maps a nested path under a section route to that section", () => {
    expect(routeToTab("/files/extra")).toBe("videos");
  });

  it("returns null for routes outside every section", () => {
    expect(routeToTab("/jobs")).toBeNull();
    expect(routeToTab("/settings")).toBeNull();
    expect(routeToTab("/")).toBeNull();
  });

  it("does not confuse /image-compress with /images", () => {
    expect(routeToTab("/image-compress")).toBe("images");
    expect(routeToTab("/images")).toBe("images");
  });

  it("maps /audio-compress to the audio section, not videos", () => {
    expect(routeToTab("/audio-compress")).toBe("audio");
    expect(routeToTab("/audio-files")).toBe("audio");
  });
});

describe("sectionItemsById", () => {
  it("returns the tools items regardless of library flags", () => {
    expect(sectionItemsById("tools", false, false).map((i) => i.label)).toEqual([
      "Organize",
      "Identify",
      "Subtitles",
      "Audio Controls",
      "Downloads",
      "Galleries",
      "Custom Shows",
    ]);
  });

  it("groups the Tools items under General and Download", () => {
    const tools = SECTIONS.find((s) => s.id === "tools")!;
    const groups = Object.fromEntries(tools.items.map((i) => [i.label, i.group]));
    expect(groups).toEqual({
      Organize: "General",
      Identify: "General",
      Subtitles: "General",
      "Audio Controls": "General",
      Downloads: "Download",
      Galleries: "Download",
      "Custom Shows": "Download",
    });
    expect(routeToTab("/custom-shows/3")).toBe("tools");
  });

  it("splits items into runs of the same group, and leaves ungrouped sections whole", () => {
    const tools = SECTIONS.find((s) => s.id === "tools")!;
    expect(groupedItems(tools.items).map((g) => [g.group, g.items.length])).toEqual([
      ["General", 4],
      ["Download", 3],
    ]);
    const videos = SECTIONS.find((s) => s.id === "videos")!;
    expect(groupedItems(videos.items)).toEqual([{ group: null, items: videos.items }]);
  });

  it("lists Organize under Tools and routes it to the tools section", () => {
    const tools = SECTIONS.find((s) => s.id === "tools")!;
    expect(tools.items.map((i) => i.to)).toContain("/organize");
    expect(routeToTab("/organize")).toBe("tools");
    expect(routeLabel("/organize")).toBe("Organize · Tools");
  });

  it("collapses videos to just Files when there are no video libraries", () => {
    expect(sectionItemsById("videos", false, true).map((i) => i.label)).toEqual(["Files"]);
  });

  it("returns the full images list once an image library exists", () => {
    const byId = (id: string) => SECTIONS.find((s) => s.id === id)!;
    expect(sectionItemsById("images", false, true)).toEqual(byId("images").items);
  });

  it("returns [] for an unknown section id", () => {
    // @ts-expect-error deliberately passing an invalid id
    expect(sectionItemsById("nope", true, true)).toEqual([]);
  });
});
