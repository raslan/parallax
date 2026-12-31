// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";

vi.mock("@/components/VirtualizedGrid", () => ({
  VirtualizedGrid: ({
    items,
    renderItem,
  }: {
    items: { id: number }[];
    renderItem: (f: { id: number }) => ReactNode;
  }) => items.map((f) => <div key={f.id}>{renderItem(f)}</div>),
}));

import { AudioFileBrowser } from "@/components/files/AudioFileBrowser";
import { VideoFileBrowser } from "@/components/files/VideoFileBrowser";
import { ImageFileBrowser } from "@/components/images/ImageFileBrowser";
import { followJobs, resetJobFiles } from "@/lib/jobFilesStore";
import type { AudioFile } from "@/types/audio";
import type { CatalogueKind } from "@/types/catalogue";
import type { VideoFile } from "@/types/file";
import type { ImageFile } from "@/types/image";
import type { Job } from "@/types/job";
import type { JobFile } from "@/types/jobFile";

const row = (id: number, ext: string) => ({
  id,
  filename: `f${id}.${ext}`,
  path: `/m/f${id}.${ext}`,
  size: 1000,
  file_mtime: null,
});
const images = [1, 2].map((id) => ({ ...row(id, "png"), extension: "png", detections: [] }));
const audio = [1, 2].map((id) => row(id, "mp3"));
const videos = [1, 2].map((id) => row(id, "mp4"));

/** Puts file 1 of the kind in a job. */
async function job(
  kind: CatalogueKind,
  type: string,
  file: Partial<JobFile>,
  status = "running",
  progress?: Record<string, number>,
) {
  const { path } = { image: images, audio, video: videos }[kind][0]!;
  const files = [
    { id: 1, path, state: "queued", size: 1000, codec: "png", result_path: null, error: null },
  ].map((f) => ({ result_size: null, ...f, ...file }) as JobFile);
  const read = () => Promise.resolve({ kind, files });
  const at = (s: string) =>
    ({ id: 1, type, status: s, processed_files: 0, file_progress: progress }) as unknown as Job;
  await act(async () => {
    followJobs([at("running")], read, () => {});
    await vi.advanceTimersByTimeAsync(10);
    followJobs([at(status)], read, () => {});
    await vi.advanceTimersByTimeAsync(10);
  });
}

const common = {
  scrollElement: null,
  selected: new Set<number>(),
  marquee: { onMarqueeStart: () => {}, onMarquee: () => {} },
  jobs: { onUndo: () => Promise.resolve() },
};

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  resetJobFiles();
  vi.useRealTimers();
});

describe.each(["grid", "list"] as const)("images in a %s", (viewMode) => {
  const show = (selecting: boolean) => {
    const calls = { onToggle: vi.fn(), onOpen: vi.fn() };
    render(
      <ImageFileBrowser
        {...common}
        {...calls}
        items={images as unknown as ImageFile[]}
        viewMode={viewMode}
        cardSize={200}
        selecting={selecting}
      />,
    );
    return calls;
  };

  it("a click opens, and selects while selecting", () => {
    const off = show(false);
    fireEvent.click(screen.getAllByText("f2.png")[0]!);
    expect(off.onOpen).toHaveBeenCalledTimes(1);
    expect(off.onToggle).not.toHaveBeenCalled();
    cleanup();
    const on = show(true);
    fireEvent.click(screen.getAllByText("f2.png")[0]!);
    expect(on.onToggle).toHaveBeenCalledWith(2);
  });

  it("a waiting file says so and cannot be picked", async () => {
    const calls = show(true);
    await job("image", "image_compress", { state: "queued" });
    expect(screen.getByText("Queued")).toBeTruthy();
    fireEvent.click(screen.getAllByText("f1.png")[0]!);
    expect(calls.onToggle).not.toHaveBeenCalled();
  });

  it("a file being worked on says how far along it is", async () => {
    show(false);
    await job("image", "image_compress", { state: "running" }, "running", { "1": 0.43 });
    const bar = screen.getByRole("progressbar", { name: "Progress of f1.png" });
    expect(bar.getAttribute("aria-valuenow")).toBe("43");
    expect(screen.getByText("43%")).toBeTruthy();
    if (viewMode === "grid") expect(screen.getByText("Compressing")).toBeTruthy();
  });

  it("an upscaled image is not shown as one that grew", async () => {
    show(false);
    await job("image", "image_upscale", { state: "done", result_size: 9216 }, "completed");
    expect(screen.queryByText("+822%")).toBeNull();
    expect(screen.getByText("Upscaled, 9.0 KB")).toBeTruthy();
  });
});

it("a merged video says so, not how it compares with one of its parts", async () => {
  render(
    <VideoFileBrowser
      {...common}
      items={videos as unknown as VideoFile[]}
      viewMode="grid"
      cardSize={200}
      onToggle={() => {}}
      onPlay={() => {}}
    />,
  );
  await job("video", "splice_merge", { state: "done", result_size: 9216 }, "completed");
  expect(screen.getByText("Merged, 9.0 KB")).toBeTruthy();
  expect(screen.getByText("Done")).toBeTruthy();
});

it.each(["grid", "list"] as const)(
  "turns the pictures in a %s, except a finished file's",
  async (viewMode) => {
    const view = render(
      <VideoFileBrowser
        {...common}
        items={videos as unknown as VideoFile[]}
        viewMode={viewMode}
        cardSize={200}
        turn={90}
        onToggle={() => {}}
        onPlay={() => {}}
      />,
    );
    await job("video", "toolbox_fix", { state: "done", result_size: 1000 }, "completed");
    const turned = [...view.container.querySelectorAll("img")].map((i) =>
      i.classList.contains("rotate-90"),
    );
    expect(turned).toEqual([false, true]);
  },
);

it("a waiting audio file says so and cannot be picked", async () => {
  const onToggle = vi.fn();
  render(
    <AudioFileBrowser
      {...common}
      items={audio as unknown as AudioFile[]}
      onToggle={onToggle}
      onPlay={() => {}}
      selecting
    />,
  );
  await job("audio", "audio_compress", { state: "queued" });
  expect(screen.getByText("Queued")).toBeTruthy();
  fireEvent.click(screen.getByText("f1.mp3"));
  expect(onToggle).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("f2.mp3"));
  expect(onToggle).toHaveBeenCalledWith(2);
});

it.each(["grid", "list"] as const)("a picked video shows its place in a %s", (viewMode) => {
  render(
    <VideoFileBrowser
      {...common}
      items={videos as unknown as VideoFile[]}
      viewMode={viewMode}
      cardSize={200}
      selected={new Set([2])}
      selecting
      place={(f) => (f.id === 2 ? 7 : undefined)}
      onToggle={() => {}}
      onPlay={() => {}}
    />,
  );
  expect(screen.getByText("7")).toBeTruthy();
  expect(screen.getByLabelText("Select f2.mp4, number 7")).toBeTruthy();
  expect(screen.getByLabelText("Select f1.mp4")).toBeTruthy();
});

it("an audio row with a result keeps its last column's room, so the columns stay in line", async () => {
  render(
    <AudioFileBrowser
      {...common}
      items={audio as unknown as AudioFile[]}
      onToggle={() => {}}
      onPlay={() => {}}
      listHeader={<div />}
      trailing={(f) => <span>estimate {f.id}</span>}
    />,
  );
  await job("audio", "audio_compress", { state: "done", result_size: 400 }, "completed");
  expect(screen.getByText(/1000.0 B to 400.0 B/)).toBeTruthy();
  expect(screen.getByText("estimate 1").closest(".invisible")).toBeTruthy();
  expect(screen.getByText("estimate 2").closest(".invisible")).toBeNull();
});
