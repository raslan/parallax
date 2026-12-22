// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { useEditTracks } from "./useEditTracks";
import type { FileDetails } from "@/types/organize";

afterEach(cleanup);

const holding = (...languages: string[]): FileDetails => ({
  duration: 1,
  width: 1,
  height: 1,
  codec: "h264",
  bitrate: 1,
  version: "1:1",
  audio_tracks: languages.map((language, index) => ({
    index,
    codec: "aac",
    language,
    title: null,
    default: index === 0,
    channels: 2,
    layout: "stereo",
    sample_rate: 48000,
    bitrate: 1,
  })),
});

const DETAILS = {
  "/a": holding("jpn", "eng"),
  "/b": holding("eng", "jpn"),
  "/c": holding("eng", "jpn"),
};

it("keeps a hand edit through a selection change, until the rule changes", () => {
  const { result, rerender } = renderHook(({ files }) => useEditTracks(files, DETAILS), {
    initialProps: { files: [{ path: "/a" }] },
  });
  const group = () => result.current.groups[0]!;
  const picked = () => group().labels[result.current.edits[group().id]!.defaultKey as number];

  act(() => result.current.show());
  act(() =>
    result.current.setEdit(group(), {
      ...result.current.edits[group().id]!,
      defaultKey: group().labels.indexOf("English"),
    }),
  );
  rerender({ files: [{ path: "/a" }, { path: "/b" }, { path: "/c" }] });
  // The group's order flipped with the selection; the pick stays on English.
  expect(group().labels).toEqual(["English", "Japanese"]);
  expect(picked()).toBe("English");

  act(() =>
    result.current.changeRule({ defaultLanguage: "jpn", keepOnly: null, combineAll: false }),
  );
  expect(picked()).toBe("Japanese");
});
