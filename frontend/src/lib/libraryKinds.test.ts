import { describe, expect, it } from "vitest";
import { kindsToAdd } from "./libraryKinds";

describe("kindsToAdd", () => {
  it("ticks nothing before the count arrives", () => {
    expect(kindsToAdd(undefined, {})).toEqual([]);
  });

  it("ticks the types the folder holds files of, and leaves the empty ones", () => {
    expect(kindsToAdd({ video: 4, image: 0, audio: 2 }, {})).toEqual(["video", "audio"]);
  });

  it("lets the owner's own choice win either way", () => {
    expect(kindsToAdd({ video: 4, image: 0, audio: 2 }, { video: false, image: true })).toEqual([
      "image",
      "audio",
    ]);
  });
});
