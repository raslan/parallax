// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { AddSourceDialog } from "./AddSourceDialog";
import type { ShowProbe, ShowVideo } from "@/types/shows";

vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);

afterEach(cleanup);

const probe = (over: Partial<ShowProbe> = {}): ShowProbe => ({
  kind: "channel",
  id: "c1",
  title: "Alpha",
  supports_sections: true,
  playlists: [
    { id: "p1", title: "Part One", url: "https://y/playlist?list=p1" },
    { id: "p2", title: "Part Two", url: "https://y/playlist?list=p2" },
    { id: "p3", title: "Extras", url: "https://y/playlist?list=p3" },
  ],
  ...over,
});

const videos: ShowVideo[] = [
  {
    video_id: "v1",
    title: "First clip",
    duration: 60,
    thumbnail: null,
    uploader: "A",
    section: "videos",
  },
  {
    video_id: "v2",
    title: "Second clip",
    duration: 90,
    thumbnail: null,
    uploader: "A",
    section: "videos",
  },
];

async function setup(
  found: ShowProbe = probe(),
  seasonsInUse: number[] = [],
  errors: Record<string, string> = {},
) {
  const onProbe = vi.fn().mockResolvedValue(found);
  const onListVideos = vi.fn().mockResolvedValue(videos);
  const onSubmit = vi.fn();
  const onEdit = vi.fn();
  render(
    <AddSourceDialog
      open
      onOpenChange={() => {}}
      busy={false}
      onProbe={onProbe}
      onListVideos={onListVideos}
      onSubmit={onSubmit}
      seasonsInUse={seasonsInUse}
      errors={errors}
      failure={null}
      onEdit={onEdit}
    />,
  );
  fireEvent.change(screen.getByLabelText("Link"), { target: { value: "https://y/@alpha" } });
  fireEvent.click(screen.getByRole("button", { name: "Look up" }));
  await screen.findByText("Part One");
  return { onProbe, onListVideos, onSubmit, onEdit };
}

const tick = (name: string) => fireEvent.click(screen.getByRole("checkbox", { name }));
const submit = () => fireEvent.click(screen.getByRole("button", { name: "Add source" }));

describe("AddSourceDialog", () => {
  it("probes a pasted channel link and lists its playlists with proposed seasons", async () => {
    const { onProbe } = await setup();
    expect(onProbe).toHaveBeenCalledWith("https://y/@alpha");
    tick("Part One");
    tick("Part Two");
    expect(screen.getByLabelText("Season for Part One")).toHaveProperty("value", "1");
    expect(screen.getByLabelText("Season for Part Two")).toHaveProperty("value", "2");
  });

  it("leaves 'also take videos outside' off by default", async () => {
    await setup();
    expect(
      screen.getByRole("checkbox", { name: /outside these playlists/ }).getAttribute("data-state"),
    ).toBe("unchecked");
  });

  it("shows a number field for Latest and a video picker with its own search", async () => {
    const { onListVideos } = await setup();
    fireEvent.click(screen.getByRole("radio", { name: "Latest" }));
    expect(screen.getByLabelText("How many of the latest videos")).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: "Start at a chosen video" }));
    fireEvent.click(screen.getByRole("button", { name: /Pick a video/ }));
    await screen.findByText("First clip");
    expect(onListVideos).toHaveBeenCalledWith("https://y/@alpha", false, false);
    fireEvent.change(screen.getByLabelText("Search videos…"), { target: { value: "second" } });
    expect(screen.queryByText("First clip")).toBeNull();
    fireEvent.click(screen.getByText("Second clip"));
    expect(screen.getByRole("button", { name: /Second clip/ })).toBeTruthy();
  });

  it("hides the season boxes for By uploader and By upload year", async () => {
    await setup();
    tick("Part One");
    expect(screen.getByLabelText("Season for Part One")).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: "By uploader" }));
    expect(screen.queryByLabelText("Season for Part One")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "By upload year" }));
    expect(screen.queryByLabelText("Season for Part One")).toBeNull();
  });

  it("offers Shorts and Live streams only when the probe supports sections", async () => {
    await setup();
    expect(screen.getByRole("checkbox", { name: "Shorts" })).toBeTruthy();
    cleanup();
    await setup(probe({ supports_sections: false }));
    expect(screen.queryByText("Shorts")).toBeNull();
    expect(screen.queryByText("Live streams")).toBeNull();
  });

  it("submits one source per ticked playlist, then the outside source last", async () => {
    const { onSubmit } = await setup();
    tick("Part Two");
    tick("Part One");
    fireEvent.change(screen.getByLabelText("Season for Part One"), { target: { value: "7" } });
    fireEvent.click(screen.getByRole("checkbox", { name: /outside these playlists/ }));
    submit();
    const sent = onSubmit.mock.calls[0]![0];
    expect(sent.map((s: { url: string }) => s.url)).toEqual([
      "https://y/playlist?list=p2",
      "https://y/playlist?list=p1",
      "https://y/@alpha",
    ]);
    expect(sent.map((s: { season_number: number }) => s.season_number)).toEqual([1, 7, 2]);
  });

  it("will not submit two playlists with the same season number, and says why", async () => {
    await setup();
    tick("Part One");
    tick("Part Two");
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.change(screen.getByLabelText("Season for Part Two"), { target: { value: "1" } });
    expect(screen.getByRole("button", { name: "Add source" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("alert").textContent).toMatch(/already used/);
  });

  it("proposes the lowest unused season after ticks come and go", async () => {
    await setup();
    tick("Part One");
    tick("Part Two");
    tick("Part One");
    tick("Extras");
    expect(screen.getByLabelText("Season for Extras")).toHaveProperty("value", "1");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("proposes seasons the show does not already use and flags a typed clash", async () => {
    await setup(probe(), [1, 2]);
    tick("Part One");
    expect(screen.getByLabelText("Season for Part One")).toHaveProperty("value", "3");
    fireEvent.change(screen.getByLabelText("Season for Part One"), { target: { value: "2" } });
    expect(screen.getByRole("alert").textContent).toMatch(/already used/);
    expect(screen.getByLabelText("Season for Part One").getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByRole("button", { name: "Add source" }).hasAttribute("disabled")).toBe(true);
  });

  it("keeps the season typed for a playlist when it is unticked and ticked again", async () => {
    await setup();
    tick("Part One");
    fireEvent.change(screen.getByLabelText("Season for Part One"), { target: { value: "7" } });
    tick("Part One");
    tick("Part One");
    expect(screen.getByLabelText("Season for Part One")).toHaveProperty("value", "7");
  });

  it("asks for the videos again when Shorts or Live is ticked after the picker opened", async () => {
    const { onListVideos } = await setup();
    fireEvent.click(screen.getByRole("radio", { name: "Start at a chosen video" }));
    fireEvent.click(screen.getByRole("button", { name: /Pick a video/ }));
    await screen.findByText("First clip");
    fireEvent.click(screen.getByRole("checkbox", { name: "Shorts" }));
    fireEvent.click(screen.getByRole("button", { name: /Pick a video/ }));
    await waitFor(() =>
      expect(onListVideos).toHaveBeenLastCalledWith("https://y/@alpha", true, false),
    );
  });

  it("blocks a season picked twice in the same batch, on the row that repeats it", async () => {
    await setup();
    tick("Part One");
    tick("Part Two");
    fireEvent.change(screen.getByLabelText("Season for Part Two"), { target: { value: "1" } });
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(screen.getByLabelText("Season for Part Two").getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByLabelText("Season for Part One").getAttribute("aria-invalid")).toBeNull();
    expect(screen.getByRole("button", { name: "Add source" }).hasAttribute("disabled")).toBe(true);
  });

  it("shows a server refusal under the row it belongs to", async () => {
    await setup(probe(), [], { "https://y/playlist?list=p2": "Season 2 is already in use" });
    tick("Part One");
    tick("Part Two");
    expect(screen.getByText("Season 2 is already in use")).toBeTruthy();
  });

  it("tells the page a row's refusal is stale once its season is edited", async () => {
    const { onEdit } = await setup();
    tick("Part Two");
    fireEvent.change(screen.getByLabelText("Season for Part Two"), { target: { value: "4" } });
    expect(onEdit).toHaveBeenCalledWith("https://y/playlist?list=p2");
  });

  it("filters playlists without losing ticks or seasons", async () => {
    const { onSubmit } = await setup();
    tick("Part One");
    tick("Part Two");
    fireEvent.change(screen.getByLabelText("Season for Part Two"), { target: { value: "5" } });
    const search = screen.getByLabelText("Search playlists…");
    fireEvent.change(search, { target: { value: "extras" } });
    expect(screen.queryByText("Part One")).toBeNull();
    expect(screen.getByText(/1 of 3 shown · 2 ticked \(2 hidden\)/)).toBeTruthy();
    fireEvent.change(search, { target: { value: "" } });
    submit();
    const sent = onSubmit.mock.calls[0]![0];
    expect(sent.map((s: { season_number: number }) => s.season_number)).toEqual([1, 5]);
  });

  it("shows a probe error and submits nothing", async () => {
    const onProbe = vi
      .fn()
      .mockRejectedValue(new Error('400: {"detail":"That link is a single video."}'));
    render(
      <AddSourceDialog
        open
        onOpenChange={() => {}}
        busy={false}
        onProbe={onProbe}
        onListVideos={vi.fn()}
        onSubmit={vi.fn()}
        seasonsInUse={[]}
        errors={{}}
        failure={null}
        onEdit={vi.fn()}
      />,
    );
    fireEvent.change(screen.getByLabelText("Link"), { target: { value: "https://y/watch?v=1" } });
    fireEvent.click(screen.getByRole("button", { name: "Look up" }));
    await waitFor(() => expect(screen.getByText("That link is a single video.")).toBeTruthy());
    expect(
      within(document.body).queryByRole("button", { name: "Add source" })?.hasAttribute("disabled"),
    ).toBe(true);
  });
});

describe("AddSourceDialog with a link to one video", () => {
  const clip = (): ShowProbe => ({
    kind: "video",
    id: "abc",
    title: "One clip",
    supports_sections: false,
    playlists: [],
  });

  async function setupVideo(seasonsInUse: number[] = [], errors: Record<string, string> = {}) {
    const onProbe = vi.fn().mockResolvedValue(clip());
    const onSubmit = vi.fn();
    render(
      <AddSourceDialog
        open
        onOpenChange={() => {}}
        busy={false}
        onProbe={onProbe}
        onListVideos={vi.fn()}
        onSubmit={onSubmit}
        seasonsInUse={seasonsInUse}
        errors={errors}
        failure={null}
        onEdit={vi.fn()}
      />,
    );
    fireEvent.change(screen.getByLabelText("Link"), { target: { value: "https://y/watch?v=abc" } });
    fireEvent.click(screen.getByRole("button", { name: "Look up" }));
    await screen.findByText("One clip");
    return { onSubmit };
  }

  it("names it a video and offers only a season number and hold for review", async () => {
    await setupVideo();
    expect(screen.getByText(/Video/)).toBeTruthy();
    expect(screen.getByLabelText("Season number")).toBeTruthy();
    expect(screen.getByText("Hold for review")).toBeTruthy();
    expect(screen.queryByText("Seasons")).toBeNull();
    expect(screen.queryByText("First sync")).toBeNull();
    expect(screen.queryByText("Shorts")).toBeNull();
    expect(screen.queryByText("Playlists to use")).toBeNull();
  });

  it("suggests the lowest free season and sends one fixed source", async () => {
    const { onSubmit } = await setupVideo([1, 2]);
    expect((screen.getByLabelText("Season number") as HTMLInputElement).value).toBe("3");
    fireEvent.click(screen.getByText("Hold for review"));
    submit();
    expect(onSubmit).toHaveBeenCalledWith([
      {
        url: "https://y/watch?v=abc",
        season_rule: "fixed",
        season_number: 3,
        hold_for_review: true,
        first_sync_mode: "all",
        first_sync_value: null,
        include_shorts: false,
        include_live: false,
      },
    ]);
  });

  it("blocks a season the show already uses", async () => {
    await setupVideo([1, 2]);
    fireEvent.change(screen.getByLabelText("Season number"), { target: { value: "2" } });
    expect(screen.getByRole("alert").textContent).toMatch(/already used/);
    expect(screen.getByRole("button", { name: "Add source" }).hasAttribute("disabled")).toBe(true);
  });

  it("shows the server's refusal", async () => {
    await setupVideo([], { "https://y/watch?v=abc": "This show already has that video" });
    expect(screen.getByText("This show already has that video")).toBeTruthy();
  });
});
