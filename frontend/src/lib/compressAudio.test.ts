import { describe, expect, it } from "vitest";
import type { AudioTrack } from "@/types/file";
import type { CompressAudioOptions } from "@/types/compress";
import { audioChoice, audioTargetKbps, estimateAudioBytes } from "./compressAudio";

const OPTS: CompressAudioOptions = {
  modes: ["auto", "copy", "reencode"],
  qualities: [
    { id: "low", kbps: 128 },
    { id: "medium", kbps: 192 },
    { id: "high", kbps: 256 },
  ],
  web_safe_codecs: ["aac", "flac", "mp3", "opus", "vorbis"],
};

const track = (codec: string, channels: number, kbps: number | null): AudioTrack => ({
  index: 1,
  codec,
  channels,
  layout: null,
  sample_rate: 48000,
  bitrate: kbps ? kbps * 1000 : null,
  language: null,
  title: null,
  default: false,
});
const pick = (mode: string, quality = "medium", stereo = false, repair = false) => ({
  mode,
  quality,
  stereo,
  combine: false,
  repair,
});

describe("audioChoice (mirrors the backend's _audio_choice)", () => {
  it("auto copies what a browser plays and converts the rest, surround at double rate", () => {
    expect(audioChoice(track("aac", 2, 128), pick("auto"), OPTS)).toBeNull();
    expect(audioChoice(track("ac3", 6, 640), pick("auto"), OPTS)).toBe(384);
  });

  it("copy never converts", () => {
    expect(audioChoice(track("eac3", 6, 640), pick("copy"), OPTS)).toBeNull();
  });

  it("reencode never up-converts and leaves an AAC track at or under the target alone", () => {
    expect(audioChoice(track("ac3", 2, 192), pick("reencode", "high"), OPTS)).toBe(192);
    expect(audioChoice(track("aac", 2, 96), pick("reencode", "high"), OPTS)).toBeNull();
    expect(audioChoice(track("aac", 2, 160), pick("reencode", "high"), OPTS)).toBeNull();
    expect(audioChoice(track("aac", 2, 320), pick("reencode", "medium"), OPTS)).toBe(192);
  });

  it("folding to stereo lowers the target and lossless has no source rate to stay under", () => {
    expect(audioChoice(track("dts", 6, 1509), pick("reencode", "medium", true), OPTS)).toBe(192);
    expect(audioChoice(track("flac", 2, 900), pick("reencode", "low"), OPTS)).toBe(128);
  });

  it("a changed container converts every track whatever the mode", () => {
    expect(audioChoice(track("aac", 2, 128), pick("copy"), OPTS, true)).toBe(128);
  });

  it("repair converts every track whatever the mode, never above its own rate", () => {
    const repair = (mode: string) => pick(mode, "medium", false, true);
    expect(audioChoice(track("aac", 2, 96), repair("copy"), OPTS)).toBe(96);
    expect(audioChoice(track("aac", 2, 96), repair("auto"), OPTS)).toBe(96);
    expect(audioChoice(track("ac3", 6, 640), repair("copy"), OPTS)).toBe(384);
  });
});

describe("estimateAudioBytes", () => {
  it("is the audio before and after the pick, over the duration", () => {
    const tracks = [track("aac", 2, 128), track("ac3", 6, 640)];
    const secs = 100;
    expect(estimateAudioBytes(tracks, secs, pick("copy"), OPTS)).toEqual({
      before: (768_000 * secs) / 8,
      after: (768_000 * secs) / 8,
    });
    expect(estimateAudioBytes(tracks, secs, pick("auto"), OPTS)).toEqual({
      before: (768_000 * secs) / 8,
      after: (128_000 * secs) / 8 + (384_000 * secs) / 8,
    });
  });

  it("counts a track with no bitrate as nothing, and a file with no tracks as zero", () => {
    expect(estimateAudioBytes([track("ac3", 6, null)], 100, pick("auto"), OPTS)).toEqual({
      before: 0,
      after: 0,
    });
    expect(estimateAudioBytes(null, 100, pick("auto"), OPTS)).toEqual({ before: 0, after: 0 });
    expect(estimateAudioBytes([track("ac3", 6, 640)], 100, pick("auto"), undefined)).toEqual({
      before: 0,
      after: 0,
    });
  });

  it("counts one track for a file that will be combined, at the picked quality", () => {
    const tracks = [track("aac", 2, 128), track("aac", 2, 128), track("ac3", 6, 640)];
    const secs = 100;
    const before = (896_000 * secs) / 8;
    const after = (p: ReturnType<typeof pick>) =>
      estimateAudioBytes(tracks, secs, p, OPTS, true).after;

    expect(estimateAudioBytes(tracks, secs, pick("auto"), OPTS, true).before).toBe(before);
    expect(after(pick("auto"))).toBe((384_000 * secs) / 8);
    expect(after(pick("auto", "low", true))).toBe((128_000 * secs) / 8);
    // Copy hides the quality and surround choices, so the track is made at the usual rate.
    expect(after(pick("copy", "low", true))).toBe((384_000 * secs) / 8);
    expect(after(pick("copy", "low", true, true))).toBe((128_000 * secs) / 8);
  });

  it("counts a lossless combined track as its largest source", () => {
    const tracks = [track("flac", 2, 900), track("flac", 2, 700)];
    expect(estimateAudioBytes(tracks, 100, pick("auto"), OPTS, true)).toEqual({
      before: (1_600_000 * 100) / 8,
      after: (900_000 * 100) / 8,
    });
  });

  it("adds no combined track to a file whose audio size is unknown", () => {
    const tracks = [track("aac", 2, null), track("aac", 2, null)];
    expect(estimateAudioBytes(tracks, 100, pick("auto"), OPTS, true)).toEqual({
      before: 0,
      after: 0,
    });
  });

  it("targets double the stereo rate for surround", () => {
    expect(audioTargetKbps(OPTS.qualities, "medium", 6)).toBe(384);
    expect(audioTargetKbps(OPTS.qualities, "medium", 2)).toBe(192);
    expect(audioTargetKbps(OPTS.qualities, "medium", null)).toBe(192);
  });
});
