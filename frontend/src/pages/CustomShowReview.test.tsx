// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router";

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    api: {
      ...actual.api,
      getShow: vi.fn(),
      listShowEpisodes: vi.fn(),
      approveShowVideo: vi.fn(),
      rejectShowVideo: vi.fn(),
      approveAllShowVideos: vi.fn(),
    },
  };
});
const env = vi.hoisted(() => ({ desktop: true, confirm: true }));
vi.mock("@/hooks/useIsDesktop", () => ({ useIsDesktop: () => env.desktop }));
const confirmSpy = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/useConfirm", () => ({
  useConfirm: () => (opts: unknown) => {
    confirmSpy(opts);
    return Promise.resolve(env.confirm);
  },
}));

const toastSpy = vi.hoisted(() => ({ warning: vi.fn() }));
vi.mock("sonner", () => ({ toast: toastSpy }));

import { api } from "@/lib/api";
import { CustomShowReview } from "./CustomShowReview";
import type { ShowEpisode } from "@/types/shows";

afterEach(cleanup);

const show = {
  id: 4,
  name: "Alpha",
  folder: "/shows/Alpha",
  episode_order: "playlist" as const,
  write_metadata: true,
  options: {
    quality: "best",
    codec: "auto",
    download_subs: false,
    sub_langs: "en",
    impersonate: null,
    embed_metadata: true,
    embed_chapters: true,
  },
  created_at: null,
  last_synced_at: null,
  episode_count: 0,
  season_count: 0,
  held_count: 3,
  missing_count: 0,
  syncing: false,
  has_poster: false,
  season_numbers_in_use: [],
  sources: [
    {
      id: 9,
      show_id: 4,
      position: 0,
      url: "https://y/a",
      kind: "playlist" as const,
      title: "Part Two",
      season_rule: "fixed" as const,
      season_number: 2,
      hold_for_review: true,
      include_shorts: false,
      include_live: false,
      first_sync_mode: "all" as const,
      first_sync_value: null,
      first_synced_at: null,
      season_locked: false,
    },
  ],
};

const held = (id: number, title: string, episode: number): ShowEpisode => ({
  id,
  video_id: `v${id}`,
  title,
  uploader: "Up",
  upload_date: "2025-03-04",
  duration: 1270,
  thumbnail_url: `https://img.example/${id}.jpg`,
  season: 2,
  season_title: null,
  episode,
  state: "held",
  source_id: 9,
  last_error: null,
  path: null,
});

const EPISODES: ShowEpisode[] = [
  held(1, "Apple talk", 10),
  held(2, "Banana talk", 11),
  held(3, "Cherry talk", 12),
  { ...held(4, "Already filed", 1), state: "filed" },
];

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/custom-shows/4/review"]}>
        <Routes>
          <Route path="/custom-shows/:id/review" element={<CustomShowReview />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  env.desktop = true;
  env.confirm = true;
  vi.mocked(api.getShow).mockResolvedValue(show);
  vi.mocked(api.listShowEpisodes).mockResolvedValue(EPISODES);
  vi.mocked(api.approveShowVideo).mockResolvedValue({ ...held(1, "A", 1), state: "filed" });
  vi.mocked(api.rejectShowVideo).mockResolvedValue({ ...held(1, "A", 1), state: "rejected" });
  vi.mocked(api.approveAllShowVideos).mockResolvedValue({ approved: 3, skipped: [] });
});
afterEach(() => vi.clearAllMocks());

describe("CustomShowReview", () => {
  it("lists only held videos with thumbnail, title, duration and source", async () => {
    renderPage();
    expect(await screen.findByText("Apple talk")).toBeTruthy();
    expect(screen.queryByText("Already filed")).toBeNull();
    expect(screen.getAllByText(/Part Two/).length).toBe(3);
    expect(screen.getAllByText("21:10").length).toBe(3);
    expect(document.querySelector('img[src="https://img.example/1.jpg"]')).toBeTruthy();
    expect(screen.getByRole("button", { name: "Approve all (3)" })).toBeTruthy();
  });

  it("approves with the edited season and episode", async () => {
    renderPage();
    await screen.findByText("Apple talk");
    expect((screen.getByLabelText("Season for Apple talk") as HTMLInputElement).value).toBe("2");
    fireEvent.change(screen.getByLabelText("Season for Apple talk"), { target: { value: "5" } });
    fireEvent.change(screen.getByLabelText("Episode for Apple talk"), { target: { value: "7" } });
    fireEvent.click(screen.getByRole("button", { name: "Approve Apple talk" }));
    await waitFor(() =>
      expect(api.approveShowVideo).toHaveBeenCalledWith(4, 1, { season: 5, episode: 7 }),
    );
  });

  it("asks before rejecting and does nothing when declined", async () => {
    env.confirm = false;
    renderPage();
    await screen.findByText("Apple talk");
    fireEvent.click(screen.getByRole("button", { name: "Reject Apple talk" }));
    await waitFor(() => expect(confirmSpy).toHaveBeenCalled());
    expect(confirmSpy.mock.calls[0]?.[0]).toMatchObject({ destructive: true });
    expect(api.rejectShowVideo).not.toHaveBeenCalled();

    env.confirm = true;
    fireEvent.click(screen.getByRole("button", { name: "Reject Apple talk" }));
    await waitFor(() => expect(api.rejectShowVideo).toHaveBeenCalledWith(4, 1));
  });

  it("searches, keeps edits across filtering and approves only the shown", async () => {
    renderPage();
    await screen.findByText("Apple talk");
    fireEvent.change(screen.getByLabelText("Episode for Cherry talk"), {
      target: { value: "40" },
    });
    const box = screen.getByLabelText("Search held videos…");
    fireEvent.change(box, { target: { value: "ban" } });
    expect(screen.queryByText("Apple talk")).toBeNull();
    expect(screen.getByText("1 of 3 shown")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Approve shown (1)" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Approve shown (1)" }));
    await waitFor(() => expect(api.approveAllShowVideos).toHaveBeenCalledWith(4, [2]));
    expect(api.approveShowVideo).not.toHaveBeenCalled();

    fireEvent.change(box, { target: { value: "" } });
    expect((screen.getByLabelText("Episode for Cherry talk") as HTMLInputElement).value).toBe("40");
    expect(screen.getByRole("button", { name: "Approve all (3)" })).toBeTruthy();
  });

  it("approves edited videos with their numbers and the rest in one call", async () => {
    renderPage();
    await screen.findByText("Apple talk");
    fireEvent.change(screen.getByLabelText("Episode for Cherry talk"), {
      target: { value: "40" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Approve all (3)" }));
    await waitFor(() =>
      expect(api.approveShowVideo).toHaveBeenCalledWith(4, 3, { season: 2, episode: 40 }),
    );
    await waitFor(() => expect(api.approveAllShowVideos).toHaveBeenCalledWith(4, [1, 2]));
  });

  it("tells the user how many could not be filed, from the batch and from edited ones", async () => {
    vi.mocked(api.approveShowVideo).mockRejectedValue(new Error("taken"));
    vi.mocked(api.approveAllShowVideos).mockResolvedValue({ approved: 1, skipped: [2] });
    renderPage();
    await screen.findByText("Apple talk");
    fireEvent.change(screen.getByLabelText("Episode for Cherry talk"), {
      target: { value: "40" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Approve all (3)" }));
    await waitFor(() =>
      expect(toastSpy.warning).toHaveBeenCalledWith("Approved 1 of 3. 2 could not be filed."),
    );
    expect(api.approveAllShowVideos).toHaveBeenCalledWith(4, [1, 2]);
  });

  it("reports the partial result and forgets filed edits when the batch call fails", async () => {
    vi.mocked(api.approveAllShowVideos).mockRejectedValue(new Error("server down"));
    renderPage();
    await screen.findByText("Apple talk");
    const input = screen.getByLabelText("Episode for Cherry talk") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "40" } });
    fireEvent.click(screen.getByRole("button", { name: "Approve all (3)" }));
    await waitFor(() =>
      expect(toastSpy.warning).toHaveBeenCalledWith("Approved 1 of 3. 2 could not be filed."),
    );
    await waitFor(() => expect(input.value).toBe("12"));
  });

  it("sends a typed zero as typed so the server refuses it", async () => {
    renderPage();
    await screen.findByText("Apple talk");
    fireEvent.change(screen.getByLabelText("Season for Apple talk"), { target: { value: "0" } });
    fireEvent.click(screen.getByRole("button", { name: "Approve Apple talk" }));
    await waitFor(() =>
      expect(api.approveShowVideo).toHaveBeenCalledWith(4, 1, { season: 0, episode: 10 }),
    );
  });

  it("renders the stacked phone layout when not on a desktop", async () => {
    env.desktop = false;
    renderPage();
    await screen.findByText("Apple talk");
    const card = screen.getByText("Apple talk").closest("li");
    expect(card?.getAttribute("data-layout")).toBe("phone");
    expect(screen.getByRole("button", { name: "Approve all (3)" }).className).toContain("w-full");
  });

  it("says when nothing is waiting", async () => {
    vi.mocked(api.listShowEpisodes).mockResolvedValue([]);
    renderPage();
    expect(await screen.findByText("Nothing is waiting for review.")).toBeTruthy();
  });
});
