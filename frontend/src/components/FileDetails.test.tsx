// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const api = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("@/lib/api", async (original) => ({
  ...(await original<typeof import("@/lib/api")>()),
  fileDetailsApi: api,
}));

import { WithFileDetails } from "./FileDetails";

const details = {
  path: "/m/a.mkv",
  tools: {
    ffprobe: {
      data: {
        streams: [
          { codec_type: "video", codec_name: "hevc", level: 120 },
          { codec_type: "audio", codec_name: "aac", sample_rate: "48000" },
        ],
        format: { format_name: "matroska", size: "2048" },
      },
      error: null,
    },
    exiftool: { data: null, error: "Took too long" },
    mkvmerge: { data: { container: { type: "Matroska" } }, error: null },
  },
};

const show = () =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <WithFileDetails file={{ kind: "video", id: 3 }}>picture</WithFileDetails>
    </QueryClientProvider>,
  );
const search = (text: string) =>
  fireEvent.change(screen.getByRole("textbox", { name: "Search details" }), {
    target: { value: text },
  });

beforeEach(() => {
  api.get.mockReset().mockResolvedValue(details);
});
afterEach(cleanup);

describe("WithFileDetails", () => {
  it("opens the file and its first track, and folds the rest away", async () => {
    show();
    expect(await screen.findByText("matroska")).toBeTruthy();
    expect(api.get).toHaveBeenCalledWith("video", 3);
    expect(screen.getByText("120")).toBeTruthy();
    expect(screen.queryByText("48000")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Audio track 1" }));
    expect(screen.getByText("48000")).toBeTruthy();
  });

  it("search opens what matches, and says when nothing does", async () => {
    show();
    await screen.findByText("matroska");
    search("sample");
    expect(screen.getByText("48000")).toBeTruthy();
    expect(screen.queryByText("120")).toBeNull();
    search("zzz");
    expect(screen.getByText('Nothing matches "zzz".')).toBeTruthy();
  });

  it("Escape clears the search first, and only then reaches the viewer", async () => {
    show();
    await screen.findByText("matroska");
    search("sample");
    const box = screen.getByRole("textbox", { name: "Search details" });
    expect(fireEvent.keyDown(box, { key: "Escape" })).toBe(false);
    expect((box as HTMLInputElement).value).toBe("");
    expect(fireEvent.keyDown(box, { key: "Escape" })).toBe(true);
  });

  it("says what went wrong with one tool and still shows the others", async () => {
    show();
    fireEvent.click(await screen.findByRole("button", { name: "ExifTool" }));
    expect(screen.getByText("Took too long")).toBeTruthy();
    expect(screen.getByText("matroska")).toBeTruthy();
  });

  it("copies one value, on a page without the clipboard API too", async () => {
    const copied: string[] = [];
    document.execCommand = vi.fn(() => {
      copied.push((document.activeElement as HTMLTextAreaElement).value);
      return true;
    });
    show();
    fireEvent.click(await screen.findByText("matroska"));
    expect(copied).toEqual(["matroska"]);
  });

  it("shows the raw answers", async () => {
    show();
    await screen.findByText("matroska");
    fireEvent.click(screen.getByRole("button", { name: "Raw" }));
    expect(screen.getByText(/"format_name": "matroska"/)).toBeTruthy();
  });

  it("offers another try when the file cannot be read", async () => {
    api.get.mockRejectedValueOnce(new Error('404: {"detail":"File not found"}'));
    show();
    expect(await screen.findByText("File not found")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("matroska")).toBeTruthy();
  });
});
