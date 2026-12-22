// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { TrackGroupCard } from "./TrackGroupCard";
import { groupFiles, initialEdit } from "@/lib/audioTracks";

afterEach(cleanup);

const track = {
  index: null,
  codec: "aac",
  language: "kor",
  title: null,
  default: false,
  channels: 2,
  layout: "stereo",
  sample_rate: 48000,
  bitrate: 1,
};

it("says a group is matched by position while it is closed", () => {
  const [group] = groupFiles([{ path: "a", version: "1", tracks: [track, track] }]);
  render(
    <TrackGroupCard
      group={group!}
      edit={initialEdit(group!)}
      defaultOpen={false}
      onChange={() => {}}
    />,
  );
  expect(screen.getByText("matched by position")).toBeTruthy();
  expect(screen.getByText("no changes")).toBeTruthy();
});
