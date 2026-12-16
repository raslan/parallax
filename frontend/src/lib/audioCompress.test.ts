import { describe, it, expect } from "vitest";
import { estimateAudioSize, audioSavingsPct, audioCompressDoneLabel } from "./audioCompress";

describe("estimateAudioSize", () => {
  it("scales linearly with bitrate", () => {
    expect(estimateAudioSize(300, 256)).toBeCloseTo(estimateAudioSize(300, 128) * 2, -2);
  });
  it("is zero for missing duration", () => {
    expect(estimateAudioSize(null, 128)).toBe(0);
    expect(estimateAudioSize(0, 128)).toBe(0);
  });
  it("is bitrate*duration plus a small overhead", () => {
    const est = estimateAudioSize(600, 128);
    expect(est).toBeGreaterThanOrEqual(9_600_000);
    expect(est).toBeLessThanOrEqual(9_600_000 * 1.05);
  });
});

describe("audioSavingsPct", () => {
  it("never goes negative", () => {
    expect(audioSavingsPct(1000, 1500)).toBe(0);
  });
  it("computes a positive saving", () => {
    expect(audioSavingsPct(1000, 500)).toBe(50);
  });
  it("is zero when source is zero", () => {
    expect(audioSavingsPct(0, 500)).toBe(0);
  });
});

describe("audioCompressDoneLabel", () => {
  const label = (counts: object) => audioCompressDoneLabel(JSON.stringify(counts));

  it("says so when every file was skipped", () => {
    expect(label({ compressed: 0, skipped: 3 })).toMatch(/^Nothing to compress/);
  });

  it("counts the skipped ones next to the compressed", () => {
    expect(label({ compressed: 2, skipped: 1 })).toContain("1 already at the target");
  });

  it("is plain with nothing skipped or unreadable settings", () => {
    expect(label({ compressed: 2, skipped: 0 })).toBe("Compression complete");
    expect(audioCompressDoneLabel("{")).toBe("Compression complete");
  });
});
