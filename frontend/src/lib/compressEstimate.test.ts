import { describe, expect, it } from "vitest";
import constants from "../../../backend/app/services/compress_estimator.json";
import cases from "../../../backend/tests/fixtures/compress_estimate_cases.json";
import type { CompressAudioOptions, EstimatorParams } from "@/types/compress";
import type { AudioTrack } from "@/types/file";
import { estimateAudioBytes, DEFAULT_AUDIO_PICK } from "./compressAudio";
import { estimateLabel, estimateVideoSize, type EstimateInput } from "./compressEstimate";

const AUDIO_OPTS: CompressAudioOptions = {
  modes: ["auto", "copy", "reencode"],
  qualities: [
    { id: "low", kbps: 128 },
    { id: "medium", kbps: 192 },
    { id: "high", kbps: 256 },
  ],
  web_safe_codecs: ["aac", "flac", "mp3", "opus", "vorbis"],
};

type Case = {
  name: string;
  input: {
    source_size: number;
    source_codec: string | null;
    target_codec: string;
    crf: number;
    source_width: number | null;
    source_height: number | null;
    max_resolution?: number | null;
    audio_tracks?: { codec: string; channels: number; bitrate: number }[];
    duration: number | null;
    video_bitrate: number | null;
    fps: number | null;
    family: string | null;
    speed: string;
  };
  bytes: number;
  rough: boolean;
};

const CASES = cases as Case[];

function toInput(c: Case["input"]): { input: EstimateInput; params: EstimatorParams } {
  const tracks = (c.audio_tracks ?? []).map((t) => ({ ...t, index: 1 })) as unknown as AudioTrack[];
  const audio = estimateAudioBytes(tracks, c.duration, DEFAULT_AUDIO_PICK, AUDIO_OPTS);
  return {
    input: {
      size: c.source_size,
      codecName: c.source_codec,
      videoBitrate: c.video_bitrate,
      width: c.source_width,
      height: c.source_height,
      fps: c.fps,
      duration: c.duration,
      targetCodec: c.target_codec,
      crf: c.crf,
      speed: c.speed,
      maxShortSide: c.max_resolution ?? null,
      audioBefore: audio.before,
      audioAfter: audio.after,
    },
    params: {
      constants: constants as unknown as EstimatorParams["constants"],
      families: c.family ? { [c.target_codec]: c.family } : {},
    },
  };
}

describe("estimateVideoSize (mirrors the backend's estimate_size_detail)", () => {
  it.each(CASES)("matches the shared fixture: $name", (c) => {
    const { input, params } = toInput(c.input);
    const got = estimateVideoSize(input, params);
    expect(Math.abs(got.bytes - c.bytes)).toBeLessThanOrEqual(1);
    expect(got.rough).toBe(c.rough);
  });

  it("is rough, on the old table, when the estimator has not loaded", () => {
    const { input } = toInput(CASES[1]!.input);
    const got = estimateVideoSize(input, undefined);
    expect(got.rough).toBe(true);
    expect(got.bytes).toBeGreaterThan(0);
  });

  it("never returns NaN for a missing bitrate, fps or duration", () => {
    const base = CASES[1]!.input;
    for (const patch of [{ video_bitrate: null }, { fps: null }, { duration: null }]) {
      const { input, params } = toInput({ ...base, ...patch });
      const got = estimateVideoSize(input, params);
      expect(Number.isFinite(got.bytes)).toBe(true);
      expect(got.bytes).toBeGreaterThan(0);
    }
  });
});

describe("estimateLabel", () => {
  const params = toInput(CASES[0]!.input).params;

  it("says about the same inside the 0.85 to 1.15 band", () => {
    expect(estimateLabel(1000, 1000, params)).toEqual({ text: "about the same", tone: "same" });
    expect(estimateLabel(860, 1000, params).tone).toBe("same");
    expect(estimateLabel(1140, 1000, params).tone).toBe("same");
  });

  it("gives the change in percent outside it", () => {
    expect(estimateLabel(500, 1000, params)).toEqual({ text: "-50%", tone: "shrink" });
    expect(estimateLabel(1500, 1000, params)).toEqual({ text: "+50%", tone: "grow" });
  });

  it("uses the same band before the estimator has loaded, and shows a dash for an empty file", () => {
    expect(estimateLabel(900, 1000, undefined).tone).toBe("same");
    expect(estimateLabel(0, 0, undefined)).toEqual({ text: "—", tone: "none" });
  });
});
