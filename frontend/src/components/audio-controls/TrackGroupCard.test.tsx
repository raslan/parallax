// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    api: { ...actual.api, getAudioControlsSample: vi.fn(), detectAudioLanguages: vi.fn() },
    languageModelApi: { ...actual.languageModelApi, get: vi.fn() },
  };
});

import { TrackGroupCard } from "./TrackGroupCard";
import { api, languageModelApi } from "@/lib/api";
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
const model = (installed: boolean) => ({
  lang: "whisper-tiny",
  name: "Whisper tiny",
  source_lang: "mul",
  model: "Whisper tiny",
  size_bytes: 78_203_619,
  installed,
  installed_bytes: 0,
  licence: "MIT",
  licence_url: "https://example.com/l",
  upstream_url: "https://example.com/u",
  installing_job_id: null,
  active: false,
});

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
  vi.mocked(languageModelApi.get).mockResolvedValue(model(true));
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
  const tree = (shown: TrackGroup) => (
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <Card group={shown} open={open} />
      </QueryClientProvider>
    </MemoryRouter>
  );
  const view = render(tree(group));
  return { ...view, show: (next: TrackGroup) => view.rerender(tree(next)) };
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

describe("Detect language", () => {
  type Item = { path: string; track: number };
  /** Answers by track number: what each file's track says. */
  const hears = (by: (item: Item) => [string | null, number]) => async (items: Item[]) => ({
    results: items.map((item) => {
      const [language, confidence] = by(item);
      return { ...item, language, confidence };
    }),
  });
  const untagged = { ...track, language: null };
  const files = (n: number, ...tracks: (typeof jpn | typeof untagged)[]) =>
    Array.from({ length: n }, (_, i) => ({ path: `/r/${i}.mkv`, version: "1", tracks }));
  const group = (n = 2) => groupFiles(files(n, untagged, eng))[0]!;
  const detect = async () => {
    const button = await screen.findByRole("button", { name: "Detect language" });
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(button);
  };
  const sent = () => vi.mocked(api.detectAudioLanguages).mock.calls.map((c) => c[0]);

  it("links to the settings while the model is not installed", async () => {
    vi.mocked(languageModelApi.get).mockResolvedValue(model(false));
    renderCard(group());
    expect(await screen.findByText(/Needs a 75 MB model/)).toBeTruthy();
    for (const name of ["Detect language", "Settings → AI Models"]) {
      expect(screen.getByRole("link", { name }).getAttribute("href")).toBe("/settings?tab=ai");
    }
    expect(api.detectAudioLanguages).not.toHaveBeenCalled();
  });

  it("fills in what every file agrees on, without applying it", async () => {
    vi.mocked(api.detectAudioLanguages).mockImplementation(
      hears(({ track: t }) => (t === 0 ? ["jpn", 0.95] : ["eng", 0.9])),
    );
    renderCard(group());
    await detect();
    expect(await screen.findByText("Japanese (2/2)")).toBeTruthy();
    expect(screen.getByText("English (2/2)")).toBeTruthy();
    // The English track already says so.
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ languages: ["jpn", null] }),
    );
    expect(screen.getByRole("combobox", { name: "Language of Untagged" }).textContent).toBe(
      "Japanese",
    );
    expect(sent()).toEqual([
      [
        { path: "/r/0.mkv", track: 0 },
        { path: "/r/1.mkv", track: 0 },
        { path: "/r/0.mkv", track: 1 },
        { path: "/r/1.mkv", track: 1 },
      ],
    ]);
  });

  it("says it is unsure and leaves the track alone when the files disagree", async () => {
    vi.mocked(api.detectAudioLanguages).mockImplementation(
      hears(({ path, track: t }) => {
        if (t === 1) return [null, 0];
        return path === "/r/0.mkv" ? ["jpn", 0.95] : ["kor", 0.95];
      }),
    );
    renderCard(group());
    await detect();
    expect(await screen.findByText("Unsure (1/2 Japanese)")).toBeTruthy();
    expect(screen.getByText("Unsure (0/2)")).toBeTruthy();
    expect(screen.getByRole("combobox", { name: "Language of Untagged" }).textContent).toBe(
      "Untagged",
    );
    expect(onChange).not.toHaveBeenCalled();
  });

  it("can name a language the list does not offer", async () => {
    vi.mocked(api.detectAudioLanguages).mockImplementation(hears(() => ["hin", 0.99]));
    renderCard(group());
    await detect();
    await screen.findAllByText("Hindi (2/2)");
    expect(screen.getByRole("combobox", { name: "Language of Untagged" }).textContent).toBe(
      "Hindi",
    );
  });

  it("sends a big group ten at a time, leaving out removed tracks", async () => {
    vi.mocked(api.detectAudioLanguages).mockImplementation(hears(() => ["jpn", 0.95]));
    renderCard(group(12));
    fireEvent.click(screen.getAllByRole("radio", { name: "Remove" })[1]!);
    await detect();
    expect(await screen.findByText("Japanese (12/12)")).toBeTruthy();
    expect(sent().map((items) => items.length)).toEqual([10, 2]);
    expect(
      sent()
        .flat()
        .every((i) => i.track === 0),
    ).toBe(true);
  });

  it("keeps what was changed by hand while it was listening", async () => {
    let answer = () => {};
    vi.mocked(api.detectAudioLanguages).mockImplementation(
      (items) =>
        new Promise((resolve) => {
          answer = () => void hears(() => ["jpn", 0.95])(items).then(resolve);
        }),
    );
    renderCard(group());
    await detect();
    fireEvent.click(screen.getAllByRole("radio", { name: "Remove" })[1]!);
    act(() => answer());
    await screen.findAllByText("Japanese (2/2)");
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ actions: ["keep", "remove"], languages: ["jpn", null] }),
    );
  });

  it("drops an answer about files that are no longer the group's", async () => {
    let answer = () => {};
    vi.mocked(api.detectAudioLanguages).mockImplementation(
      (items) =>
        new Promise((resolve) => {
          answer = () => void hears(() => ["jpn", 0.95])(items).then(resolve);
        }),
    );
    const { show } = renderCard(group());
    await detect();
    show(group(3));
    await act(async () => answer());
    await screen.findByRole("button", { name: "Detect language" });
    expect(screen.queryByText(/Japanese \(/)).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  /** The first request waits for `answer()`; later ones answer at once. */
  const held = (by: (item: Item) => [string | null, number]) => {
    const run = { answer: () => {} };
    vi.mocked(api.detectAudioLanguages)
      .mockImplementationOnce(
        (items) =>
          new Promise((resolve) => {
            run.answer = () => void hears(by)(items).then(resolve);
          }),
      )
      .mockImplementation(hears(by));
    return run;
  };
  const shown = (label: string) =>
    screen.getByRole("combobox", { name: `Language of ${label}` }).textContent;

  it.each([
    ["another language", ["jpn", "kor"]],
    ["the tag the track already has", ["jpn", "eng"]],
  ])("keeps a pick made while listening over %s", async (_, said) => {
    const run = held(({ track: t }) => [said[t]!, 0.95]);
    renderCard(group());
    await detect();
    pick("Language of English", "French");
    await act(async () => run.answer());
    await waitFor(() => expect(shown("Untagged")).toBe("Japanese"));
    expect(shown("English")).toBe("French");
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ languages: ["jpn", "fre"] }),
    );
  });

  it("stops listening when the group's files change", async () => {
    const run = held(() => ["jpn", 0.95]);
    const { show } = renderCard(group(12));
    await detect();
    await screen.findByText("Heard 0 of 24");
    show(group(13));
    expect(vi.mocked(api.detectAudioLanguages).mock.calls[0]![1]!.aborted).toBe(true);
    await waitFor(() => expect(screen.queryByText(/Heard/)).toBeNull());
    const button = screen.getByRole("button", { name: "Detect language" });
    expect((button as HTMLButtonElement).disabled).toBe(false);
    await act(async () => run.answer());
    expect(api.detectAudioLanguages).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("goes on listening when the same files are only put in another order", async () => {
    const run = held(() => ["jpn", 0.95]);
    const same = files(2, untagged, eng);
    const { show } = renderCard(groupFiles(same)[0]!);
    await detect();
    show(groupFiles([...same].reverse())[0]!);
    expect(vi.mocked(api.detectAudioLanguages).mock.calls[0]![1]!.aborted).toBe(false);
    await act(async () => run.answer());
    expect(await screen.findAllByText("Japanese (2/2)")).toHaveLength(2);
  });

  it("gives up the request when the card goes", async () => {
    vi.mocked(api.detectAudioLanguages).mockImplementation(() => new Promise(() => {}));
    const { unmount } = renderCard(group());
    await detect();
    await waitFor(() => expect(api.detectAudioLanguages).toHaveBeenCalled());
    const signal = vi.mocked(api.detectAudioLanguages).mock.calls[0]![1]!;
    expect(signal.aborted).toBe(false);
    unmount();
    expect(signal.aborted).toBe(true);
  });

  it("says why it could not listen, and can try again", async () => {
    vi.mocked(api.detectAudioLanguages)
      .mockRejectedValueOnce(new Error('503: {"detail": "Other tracks are still being checked"}'))
      .mockImplementation(hears(() => ["jpn", 0.95]));
    renderCard(group());
    await detect();
    expect(await screen.findByText("Other tracks are still being checked")).toBeTruthy();
    await detect();
    await screen.findAllByText("Japanese (2/2)");
    expect(screen.queryByText("Other tracks are still being checked")).toBeNull();
  });
});
