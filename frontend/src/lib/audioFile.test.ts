import { describe, expect, it } from "vitest";
import { catalogueToAudioFile } from "@/lib/audioFile";
import { audioSortValue } from "@/lib/audioRows";
import { sortByValue } from "@/lib/fileRows";
import type { CatalogueRow } from "@/types/catalogue";

const row = (name: string, extra: Partial<CatalogueRow> = {}): CatalogueRow => ({
  id: 4,
  kind: "audio",
  library_id: 2,
  rel_path: `d/${name}`,
  name,
  has_thumbnail: false,
  has: [],
  missing: [],
  ...extra,
});

describe("catalogueToAudioFile", () => {
  it("maps slim and heavy values and nulls what is absent", () => {
    const file = catalogueToAudioFile(
      row("Talk.MP3", {
        size: 9,
        bitrate: 128000,
        taken_at: 5,
        sample_rate: 44100,
        channels: 2,
      }),
      "/m/lib/",
      { id: 4, shared_audio: "[]" },
    );
    expect(file).toMatchObject({
      path: "/m/lib/d/Talk.MP3",
      filename: "Talk.MP3",
      extension: ".mp3",
      size: 9,
      bitrate: 128000,
      file_date: 5,
      duration: null,
      shared_audio: "[]",
      sample_rate: 44100,
      channels: 2,
    });
  });
});

describe("sorting audio files", () => {
  it("keeps files with no value last in either direction", () => {
    const files = [
      catalogueToAudioFile(row("a.mp3", { id: 1 }), "/m"),
      catalogueToAudioFile(row("b.mp3", { id: 2, bitrate: 64 }), "/m"),
      catalogueToAudioFile(row("c.mp3", { id: 3, bitrate: 128 }), "/m"),
    ];
    const names = (dir: "asc" | "desc") =>
      sortByValue(files, (f) => audioSortValue(f, "bitrate"), dir).map((f) => f.filename);
    expect(names("asc")).toEqual(["b.mp3", "c.mp3", "a.mp3"]);
    expect(names("desc")).toEqual(["c.mp3", "b.mp3", "a.mp3"]);
  });
});
