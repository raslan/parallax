// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return { ...actual, api: { ...actual.api, getAudioControlsSample: vi.fn() } };
});

import { TrackGroupCard } from "./TrackGroupCard";
import { api } from "@/lib/api";
import { groupFiles, initialEdit, type GroupEdit, type TrackGroup } from "@/lib/audioTracks";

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
const jpn = { ...track, language: "jpn" };
const eng = { ...track, language: "eng" };

const play = vi.fn(async () => {});
const pause = vi.fn();
const sample = (silent: boolean) => ({ audio: new Blob(["mp3"]), silent });

beforeEach(() => {
  vi.clearAllMocks();
  HTMLMediaElement.prototype.play = play;
  HTMLMediaElement.prototype.pause = pause;
  URL.createObjectURL = vi.fn(() => "blob:sample");
  URL.revokeObjectURL = vi.fn();
  Element.prototype.scrollIntoView = vi.fn();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.mocked(api.getAudioControlsSample).mockResolvedValue(sample(false));
});
afterEach(cleanup);

const twoFiles = () =>
  groupFiles([
    { path: "/r/a.mkv", version: "1", tracks: [jpn, eng] },
    { path: "/r/b.mkv", version: "1", tracks: [eng, jpn] },
  ])[0]!;

const onChange = vi.fn();

function Card({ group, open }: { group: TrackGroup; open: boolean }) {
  const [edit, setEdit] = useState<GroupEdit>(initialEdit(group));
  return (
    <TrackGroupCard
      group={group}
      edit={edit}
      defaultOpen={open}
      onChange={(next) => {
        onChange(next);
        setEdit(next);
      }}
    />
  );
}

function renderCard(group: TrackGroup, open = true) {
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <Card group={group} open={open} />
    </QueryClientProvider>,
  );
}

function pick(select: string, option: string) {
  fireEvent.keyDown(screen.getByRole("combobox", { name: select }), { key: "Enter" });
  fireEvent.click(screen.getByRole("option", { name: option }));
}

const listen = (name: string) =>
  screen.getByRole("button", { name: `Listen to ${name}` }) as HTMLButtonElement;

it("says a group is matched by position while it is closed", () => {
  renderCard(groupFiles([{ path: "a", version: "1", tracks: [track, track] }])[0]!, false);
  expect(screen.getByText("matched by position")).toBeTruthy();
  expect(screen.getByText("no changes")).toBeTruthy();
});

describe("Listen", () => {
  const asked = () => vi.mocked(api.getAudioControlsSample).mock.calls.map((c) => c.slice(0, 2));

  it("asks for nothing until a track is picked, then plays it", async () => {
    renderCard(twoFiles());
    expect(api.getAudioControlsSample).not.toHaveBeenCalled();
    fireEvent.click(listen("English"));
    expect(await screen.findByRole("button", { name: "Play English" })).toBeTruthy();
    expect(asked()).toEqual([["/r/a.mkv", 1]]);
    expect(play).toHaveBeenCalled();
  });

  it("samples the chosen file at its own track number", async () => {
    renderCard(twoFiles());
    fireEvent.click(listen("English"));
    await screen.findByRole("button", { name: "Play English" });
    pick("Sample from", "b.mkv");
    // The other file's sample goes with it.
    expect(screen.queryByRole("button", { name: "Play English" })).toBeNull();
    expect(pause).toHaveBeenCalled();
    fireEvent.click(listen("English"));
    await screen.findByRole("button", { name: "Play English" });
    expect(asked().at(-1)).toEqual(["/r/b.mkv", 0]);
  });

  it("says a sample is silent instead of playing it", async () => {
    vi.mocked(api.getAudioControlsSample).mockResolvedValue(sample(true));
    renderCard(twoFiles());
    fireEvent.click(listen("Japanese"));
    expect(await screen.findByText("Silent in this file")).toBeTruthy();
    expect(listen("Japanese").disabled).toBe(true);
    expect(listen("English").disabled).toBe(false);
    expect(play).not.toHaveBeenCalled();
  });

  const reopen = () => {
    const header = screen.getByRole("button", { name: /2 files/ });
    fireEvent.click(header);
    expect(screen.queryByRole("button", { name: "Listen to English" })).toBeNull();
    fireEvent.click(header);
  };

  it("keeps a sample through closing the group, without playing it again", async () => {
    renderCard(twoFiles());
    fireEvent.click(listen("English"));
    await screen.findByRole("button", { name: "Play English" });
    play.mockClear();
    reopen();
    expect(screen.getByRole("button", { name: "Play English" })).toBeTruthy();
    expect(api.getAudioControlsSample).toHaveBeenCalledTimes(1);
    expect(play).not.toHaveBeenCalled();
    pick("Sample from", "b.mkv");
    pick("Sample from", "a.mkv");
    expect(screen.getByRole("button", { name: "Play English" })).toBeTruthy();
    expect(api.getAudioControlsSample).toHaveBeenCalledTimes(1);
    expect(play).not.toHaveBeenCalled();
  });

  it("gives up a request nothing is waiting for", () => {
    vi.mocked(api.getAudioControlsSample).mockImplementation(() => new Promise(() => {}));
    renderCard(twoFiles());
    fireEvent.click(listen("English"));
    const signal = vi.mocked(api.getAudioControlsSample).mock.calls[0]![2]!;
    expect(signal.aborted).toBe(false);
    reopen();
    expect(signal.aborted).toBe(true);
    expect(listen("English").disabled).toBe(false);
  });

  it("says why a track could not be sampled, and can try again", async () => {
    vi.mocked(api.getAudioControlsSample).mockRejectedValueOnce(
      new Error('422: {"detail": "This track could not be read"}'),
    );
    renderCard(twoFiles());
    fireEvent.click(listen("Japanese"));
    expect(await screen.findByText("This track could not be read")).toBeTruthy();
    fireEvent.click(listen("Japanese"));
    await screen.findByRole("button", { name: "Play Japanese" });
    expect(screen.queryByText("This track could not be read")).toBeNull();
  });
});

describe("Language", () => {
  it("sets a tag on the track, and takes it back with the track's own", () => {
    renderCard(twoFiles());
    pick("Language of English", "French");
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ languages: [null, "fre"] }),
    );
    pick("Language of English", "English");
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ languages: [null, null] }));
  });

  it("is not offered on a track being removed", () => {
    renderCard(twoFiles());
    fireEvent.click(screen.getAllByRole("radio", { name: "Remove" })[0]!);
    const select = screen.getByRole("combobox", { name: "Language of Japanese" });
    expect((select as HTMLButtonElement).disabled).toBe(true);
  });
});
