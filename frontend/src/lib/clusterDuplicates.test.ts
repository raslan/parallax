import { describe, expect, it } from "vitest";
import { clusterDuplicates } from "./clusterDuplicates";
import type { DuplicateCriteria } from "@/types/duplicate";
import type { VideoFile } from "@/types/file";

const BASE_CRITERIA: DuplicateCriteria = {
  use_size: false,
  use_duration: false,
  duration_tolerance: 1,
  use_resolution: false,
  use_content_date: false,
  content_date_tolerance: 86400,
  date_basis: "content",
  use_orientation: false,
  use_bitrate: false,
  bitrate_tolerance_pct: 10,
  use_filename: false,
  filename_threshold: 0.4,
  use_byte_hash: false,
  use_phash: false,
  phash_threshold: 10,
  phash_mode: "all_frames",
  phash_frames: 16,
  use_audio: false,
  audio_threshold: 0.9,
  audio_similarity: 0.75,
  audio_min_stretch: 10,
};

function file(id: number, overrides: Partial<VideoFile> = {}): VideoFile {
  return {
    id,
    library_id: 1,
    path: `/media/file${id}.mp4`,
    filename: `file${id}.mp4`,
    size: 1000,
    duration: 60,
    codec_name: "h264",
    video_bitrate: 5000,
    status: "done",
    scanned_at: null,
    transcoded_at: null,
    created_at: "2026-01-01T00:00:00Z",
    has_thumbnail: false,
    file_width: 1920,
    file_height: 1080,
    file_fps: 24,
    file_date: 0,
    file_mtime: 0,
    phash: null,
    phash_frames: null,
    byte_hash: null,
    shared_audio: null,
    container: null,
    audio_tracks: null,
    subtitle_tracks: null,
    attachment_count: null,
    ...overrides,
  };
}

describe("clusterDuplicates", () => {
  it("lists the suggested keeper first in its group, the others in their original order", () => {
    // 3 is the longest, so it is the keeper; 1, 2 and 4 follow in the order they came in.
    const files = [
      file(1, { duration: 50 }),
      file(2, { duration: 50 }),
      file(3, { duration: 60 }),
      file(4, { duration: 50 }),
    ];
    const groups = clusterDuplicates(files, { ...BASE_CRITERIA, use_size: true });
    expect(groups[0]!.keep_id).toBe(3);
    expect(groups[0]!.files.map((f) => f.id)).toEqual([3, 1, 2, 4]);
  });

  describe("shared audio", () => {
    const audio = { ...BASE_CRITERIA, use_audio: true, audio_threshold: 0.8 };
    // File 1 is the long cut. 2 and 3 are pieces of it that share nothing with each other.
    const files = () => [
      file(1, {
        shared_audio: JSON.stringify([
          [2, 1.0],
          [3, 0.9],
          [4, 0.3],
        ]),
      }),
      file(2, { shared_audio: JSON.stringify([[1, 1.0]]) }),
      file(3, { shared_audio: JSON.stringify([[1, 0.9]]) }),
      file(4, { shared_audio: JSON.stringify([[1, 0.3]]) }),
      file(5),
    ];

    it("groups files chained through the one they are inside of, at or above the threshold", () => {
      const groups = clusterDuplicates(files(), audio);
      expect(groups).toHaveLength(1);
      expect(groups[0]!.files.map((f) => f.id)).toEqual([1, 2, 3]);
    });

    it("a lower threshold pulls in weaker matches", () => {
      const groups = clusterDuplicates(files(), { ...audio, audio_threshold: 0.2 });
      expect(groups[0]!.files.map((f) => f.id)).toEqual([1, 2, 3, 4]);
    });

    it("only links files that are in the same group after the other criteria", () => {
      const groups = clusterDuplicates(
        [file(1, { size: 10, shared_audio: JSON.stringify([[2, 1.0]]) }), file(2, { size: 20 })],
        { ...audio, use_size: true },
      );
      expect(groups).toEqual([]);
    });

    it("ignores a missing or malformed value", () => {
      const groups = clusterDuplicates([file(1, { shared_audio: "not json" }), file(2)], audio);
      expect(groups).toEqual([]);
    });
  });

  it("zero criteria groups the whole library into one group", () => {
    const files = [file(1), file(2), file(3)];
    const groups = clusterDuplicates(files, BASE_CRITERIA);
    expect(groups).toHaveLength(1);
    expect(groups[0]!.files.map((f) => f.id).sort()).toEqual([1, 2, 3]);
  });

  it("zero criteria with a single file still returns one group", () => {
    const groups = clusterDuplicates([file(1)], BASE_CRITERIA);
    expect(groups).toHaveLength(1);
    expect(groups[0]!.files).toHaveLength(1);
  });

  it("size excludes files with a unique size", () => {
    const files = [file(1, { size: 100 }), file(2, { size: 100 }), file(3, { size: 999 })];
    const groups = clusterDuplicates(files, { ...BASE_CRITERIA, use_size: true });
    expect(groups).toHaveLength(1);
    expect(groups[0]!.files.map((f) => f.id).sort()).toEqual([1, 2]);
  });

  it("duration tolerance clusters within range only", () => {
    const files = [
      file(1, { duration: 60 }),
      file(2, { duration: 60.5 }),
      file(3, { duration: 200 }),
    ];
    const groups = clusterDuplicates(files, {
      ...BASE_CRITERIA,
      use_duration: true,
      duration_tolerance: 1,
    });
    expect(groups[0]!.files.map((f) => f.id).sort()).toEqual([1, 2]);
  });

  it("orientation groups by category not exact dimensions", () => {
    const files = [
      file(1, { file_width: 1920, file_height: 1080 }),
      file(2, { file_width: 1280, file_height: 720 }),
      file(3, { file_width: 1080, file_height: 1920 }),
    ];
    const groups = clusterDuplicates(files, { ...BASE_CRITERIA, use_orientation: true });
    expect(groups[0]!.files.map((f) => f.id).sort()).toEqual([1, 2]);
  });

  it("byte-hash is exact-match, no threshold", () => {
    const files = [
      file(1, { byte_hash: "aaa" }),
      file(2, { byte_hash: "aaa" }),
      file(3, { byte_hash: "bbb" }),
    ];
    const groups = clusterDuplicates(files, { ...BASE_CRITERIA, use_byte_hash: true });
    expect(groups[0]!.files.map((f) => f.id).sort()).toEqual([1, 2]);
  });

  it("byte-hash excludes files with no computed hash yet", () => {
    const files = [file(1, { byte_hash: null }), file(2, { byte_hash: null })];
    const groups = clusterDuplicates(files, { ...BASE_CRITERIA, use_byte_hash: true });
    expect(groups).toHaveLength(0);
  });

  it("pHash all_frames mode compares phash_frames via avg-of-minimums Hamming", () => {
    // phash/phash_frames are transported as decimal strings (int64 precision
    // is lost as a JSON number) — see backend/app/schemas.py FileRead.phash.
    const framesA = JSON.stringify(["0", "0", "0"]);
    const framesB = JSON.stringify(["1", "0", "0"]); // 1 bit off in one frame
    const files = [
      file(1, { phash_frames: framesA }),
      file(2, { phash_frames: framesB }),
      file(3, { phash_frames: JSON.stringify(["255", "255", "255"]) }),
    ];
    const groups = clusterDuplicates(files, {
      ...BASE_CRITERIA,
      use_phash: true,
      phash_mode: "all_frames",
      phash_threshold: 2,
    });
    expect(groups[0]!.files.map((f) => f.id).sort()).toEqual([1, 2]);
  });

  it("pHash first_frame mode compares the single phash value", () => {
    const files = [file(1, { phash: "0" }), file(2, { phash: "1" }), file(3, { phash: "15" })];
    const groups = clusterDuplicates(files, {
      ...BASE_CRITERIA,
      use_phash: true,
      phash_mode: "first_frame",
      phash_threshold: 1,
    });
    expect(groups[0]!.files.map((f) => f.id).sort()).toEqual([1, 2]);
  });

  it("pHash precision: large signed 64-bit values compare correctly over the full 64 bits", () => {
    // -8059256602948617276 as int64 corrupts to a different value if routed
    // through a JS float64 (JSON.parse would silently round it), and a
    // 32-bit-masked Hamming distance would ignore the high bits entirely —
    // this guards both regressions at once.
    const a = "-8059256602948617276";
    // Flip only the lowest bit relative to `a`.
    const aBits = BigInt.asUintN(64, BigInt(a));
    const bBits = aBits ^ 1n;
    const b = BigInt.asIntN(64, bBits).toString();
    // Flip two high bits (bits 40 and 41) — only visible with a true 64-bit
    // comparison; distance 2 from `a`, so it must NOT join a threshold-1 group.
    const cBits = aBits ^ (1n << 40n) ^ (1n << 41n);
    const c = BigInt.asIntN(64, cBits).toString();

    const files = [file(1, { phash: a }), file(2, { phash: b }), file(3, { phash: c })];
    const groups = clusterDuplicates(files, {
      ...BASE_CRITERIA,
      use_phash: true,
      phash_mode: "first_frame",
      phash_threshold: 1,
    });
    expect(groups).toHaveLength(1);
    expect(groups[0]!.files.map((f) => f.id).sort()).toEqual([1, 2]);
  });

  it("filename similarity uses bigramSimilarity", () => {
    const files = [
      file(1, { filename: "Movie.2020.1080p.mkv" }),
      file(2, { filename: "Movie.2020.720p.mkv" }),
      file(3, { filename: "Totally.Unrelated.mkv" }),
    ];
    const groups = clusterDuplicates(files, {
      ...BASE_CRITERIA,
      use_filename: true,
      filename_threshold: 0.5,
    });
    expect(groups[0]!.files.map((f) => f.id).sort()).toEqual([1, 2]);
  });

  it("stages combine as AND — a pair must survive every enabled stage", () => {
    const files = [
      file(1, { size: 100, duration: 60 }),
      file(2, { size: 100, duration: 60.2 }), // matches size AND duration
      file(3, { size: 100, duration: 200 }), // matches size only
    ];
    const groups = clusterDuplicates(files, {
      ...BASE_CRITERIA,
      use_size: true,
      use_duration: true,
      duration_tolerance: 1,
    });
    expect(groups).toHaveLength(1);
    expect(groups[0]!.files.map((f) => f.id).sort()).toEqual([1, 2]);
  });

  it("singleton groups (no match) are excluded from the result", () => {
    const files = [file(1, { size: 100 }), file(2, { size: 200 })];
    const groups = clusterDuplicates(files, { ...BASE_CRITERIA, use_size: true });
    expect(groups).toHaveLength(0);
  });

  it("picks the highest-bitrate file as keep_id within a group", () => {
    const files = [
      file(1, { size: 100, video_bitrate: 3000 }),
      file(2, { size: 100, video_bitrate: 8000 }),
    ];
    const groups = clusterDuplicates(files, { ...BASE_CRITERIA, use_size: true });
    expect(groups[0]!.keep_id).toBe(2);
  });
});

describe("the date criterion's basis", () => {
  const dated = [
    file(1, { file_date: 1000, file_mtime: 500000 }),
    file(2, { file_date: 900000, file_mtime: 500030 }), // modified 30s after file 1
    file(3, { file_date: 1030, file_mtime: 900000 }), // content date 30s after file 1
  ];
  const ids = (c: DuplicateCriteria) =>
    clusterDuplicates(dated, c).map((g) => g.files.map((f) => f.id).sort());

  it("compares the content date unless told otherwise", () => {
    const c = { ...BASE_CRITERIA, use_content_date: true, content_date_tolerance: 60 };
    expect(ids(c)).toEqual([[1, 3]]);
  });

  it("compares the date modified when asked", () => {
    const c = {
      ...BASE_CRITERIA,
      use_content_date: true,
      content_date_tolerance: 60,
      date_basis: "modified" as const,
    };
    expect(ids(c)).toEqual([[1, 2]]);
  });
});
