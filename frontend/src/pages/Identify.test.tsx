// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { stubLayout } from "@/test-layout";
import { Identify } from "./Identify";

beforeAll(() => stubLayout());

const identifyFiles = vi.hoisted(() => vi.fn());
const identifyPreview = vi.hoisted(() => vi.fn());

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    observatoryApi: { matchFavorites: () => Promise.resolve({ favorites: [] }) },
    api: {
      ...actual.api,
      getSettings: () => Promise.resolve({ tmdb_api_key: "" }),
      fsBrowse: (path: string) => Promise.resolve({ path, parent: "/", dirs: [] }),
      identifyFiles,
      identifyPreview,
    },
  };
});

const REFUSAL = "Identify cannot rename this folder, so choose the show's own folder instead.";

async function pickSource() {
  fireEvent.click(screen.getByRole("button", { name: "Browse" }));
  fireEvent.click(await screen.findByRole("button", { name: 'Select "media"' }));
}

beforeEach(() => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <Identify />
      </MemoryRouter>
    </QueryClientProvider>,
  );
});

afterEach(cleanup);

describe("a source folder the server refuses", () => {
  it("shows the server's reason on picking it and leaves no folder selected", async () => {
    identifyFiles.mockRejectedValueOnce(new Error(`400: ${JSON.stringify({ detail: REFUSAL })}`));
    await pickSource();

    expect(await screen.findByText(REFUSAL)).toBeTruthy();
    expect(screen.getByText("Pick a source folder to begin.")).toBeTruthy();
    expect(screen.getByText("None selected")).toBeTruthy();
  });

  it("clears the reason once another folder loads", async () => {
    identifyFiles.mockRejectedValueOnce(new Error(`400: ${JSON.stringify({ detail: REFUSAL })}`));
    await pickSource();
    await screen.findByText(REFUSAL);

    identifyFiles.mockResolvedValueOnce({
      path: "/media",
      files: ["/media/a.mkv"],
      guess: { title: "", year: null, type: "movie" },
      file_guesses: [{ file_path: "/media/a.mkv", season: null, episode: null }],
      mtimes: { "/media/a.mkv": 0 },
    });
    await pickSource();

    expect(await screen.findByText(/1 file loaded/)).toBeTruthy();
    expect(screen.queryByText(REFUSAL)).toBeNull();
  });
});

it("offers nothing to apply when the preview is refused", async () => {
  const clash = "“Film (2010).mkv” is already there.";
  identifyFiles.mockResolvedValueOnce({
    path: "/media",
    files: ["/media/a.mkv"],
    guess: { title: "", year: null, type: "movie" },
    file_guesses: [{ file_path: "/media/a.mkv", season: null, episode: null }],
    mtimes: { "/media/a.mkv": 0 },
  });
  const plan = {
    file_ops: [{ old_path: "/media/a.mkv", new_path: "/media/b.mkv" }],
    folder_ops: [],
    nfo_ops: [],
    image_paths: [],
    artwork: null,
    unplaced_subtitles: [],
  };
  identifyPreview
    .mockResolvedValueOnce(plan)
    .mockRejectedValueOnce(new Error(`409: ${JSON.stringify({ detail: clash })}`));
  await pickSource();
  await screen.findByText(/1 file loaded/);
  fireEvent.click(screen.getByRole("radio", { name: "Custom" }));
  const apply = () => screen.getByRole<HTMLButtonElement>("button", { name: "Apply renames" });
  const preview = () => screen.getByRole("button", { name: /Preview renames/, hidden: true });

  fireEvent.click(preview());
  await screen.findByText("b.mkv");
  expect(apply().disabled).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  fireEvent.click(preview());

  expect(await screen.findByText(clash)).toBeTruthy();
  expect(apply().disabled).toBe(true);
  expect(screen.queryByText("b.mkv")).toBeNull();
});
