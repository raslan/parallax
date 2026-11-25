// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CompressTotals } from "@/lib/imageCompress";
import { ImageCompressPanel } from "./ImageCompressPanel";

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal("ResizeObserver", ResizeObserverStub);

afterEach(cleanup);

const empty: CompressTotals = { sizeIn: 0, sizeOut: 0, groups: [], notEstimated: [] };
const resolutions = [
  { id: "original", label: "Original", max_short_side: null },
  { id: "1080p", label: "1080p", max_short_side: 1080 },
];

function setup(over: Partial<React.ComponentProps<typeof ImageCompressPanel>> = {}) {
  const props = {
    libraries: [{ id: 1, name: "Photos", path: "/lib" }] as never,
    libraryId: 1,
    onLibraryChange: vi.fn(),
    keepOriginal: true,
    onKeepOriginalChange: vi.fn(),
    format: "same" as const,
    onFormatChange: vi.fn(),
    quality: 80,
    onQualityChange: vi.fn(),
    resolutions,
    maxResolution: "original",
    onMaxResolutionChange: vi.fn(),
    strip: false,
    onStripChange: vi.fn(),
    loaded: true,
    fileCount: 4,
    libraryBytes: 4000,
    selectedCount: 0,
    selectedBytes: 0,
    selection: empty,
    library: empty,
    sampleCount: null,
    estimating: false,
    stale: false,
    ...over,
  };
  render(<ImageCompressPanel {...props} />);
  return props;
}

const open = () => fireEvent.click(screen.getByRole("button", { name: /Compression settings/ }));

describe("ImageCompressPanel", () => {
  it("has Keep originals on by default and says where the original goes", () => {
    setup();
    expect(
      screen.getByRole("switch", { name: "Keep originals" }).getAttribute("aria-checked"),
    ).toBe("true");
    expect(screen.getByText(/_quarantine\//)).toBeDefined();
  });

  it("says Restore only works when the new file has a different name", () => {
    setup();
    expect(screen.getByText(/different name/)).toBeDefined();
    expect(screen.getByText(/Restore will not overwrite it/)).toBeDefined();
  });

  it("summarises the settings on the trigger bar", () => {
    setup({ format: "jpeg", maxResolution: "1080p" });
    expect(screen.getByText("JPEG")).toBeDefined();
    expect(screen.getByText(/quality 80 · max 1080p/)).toBeDefined();
  });

  it("shows the quality slider for lossy formats and hides it for PNG", () => {
    setup({ format: "webp" });
    open();
    expect(screen.getByTestId("quality-slider")).toBeDefined();
    cleanup();
    setup({ format: "png" });
    open();
    expect(screen.queryByTestId("quality-slider")).toBeNull();
  });

  it("offers the resolution presets, the format choices and a strip switch that is off", () => {
    const props = setup();
    open();
    expect(screen.getByRole("button", { name: "1080p" })).toBeDefined();
    expect(screen.getByRole("button", { name: /^WebP/ })).toBeDefined();
    const strip = screen.getByRole("switch", { name: "Strip metadata" });
    expect(strip.getAttribute("aria-checked")).toBe("false");
    expect(screen.getByText(/EXIF and GPS.*colour profile is kept/)).toBeDefined();
    fireEvent.click(strip);
    expect(props.onStripChange).toHaveBeenCalledWith(true);
  });

  it("shows the sample size text and the groups that could not be estimated", () => {
    const library: CompressTotals = {
      sizeIn: 3000,
      sizeOut: 1500,
      groups: [],
      notEstimated: ["heic"],
    };
    setup({ library, sampleCount: 7 });
    open();
    expect(screen.getByText("Estimated from 7 sample images, real size can differ")).toBeDefined();
    // No reason is claimed: the service also leaves groups out when its time budget runs out.
    expect(screen.getByText("Not estimated: HEIC")).toBeDefined();
    expect(screen.getByText(/50% reduction/)).toBeDefined();
  });

  it("says when sampling stopped at the time limit", () => {
    const library: CompressTotals = { sizeIn: 3000, sizeOut: 1500, groups: [], notEstimated: [] };
    setup({ library, sampleCount: 7, budgetExhausted: true });
    open();
    expect(
      screen.getByText(
        "Estimated from 7 sample images, real size can differ. Stopped at the time limit",
      ),
    ).toBeDefined();
  });

  it("holds back the sample count and the not-estimated line while the estimate is stale", () => {
    const library: CompressTotals = {
      sizeIn: 3000,
      sizeOut: 1500,
      groups: [],
      notEstimated: ["heic"],
    };
    setup({ library, sampleCount: 7, stale: true, estimating: true });
    open();
    expect(screen.queryByText(/Estimated from 7 sample images/)).toBeNull();
    expect(screen.queryByText(/Not estimated/)).toBeNull();
    expect(screen.getByText("Estimating…", { selector: "p" })).toBeDefined();
  });

  it("warns in orange when the files would grow", () => {
    const selection: CompressTotals = { sizeIn: 1000, sizeOut: 1300, groups: [], notEstimated: [] };
    setup({ selection, selectedCount: 1, selectedBytes: 1000, sampleCount: 3 });
    open();
    expect(screen.getByText("Files would grow 30%")).toBeDefined();
  });

  it("shows a spinner while estimating", () => {
    setup({ estimating: true });
    open();
    expect(screen.getByRole("status", { name: "Estimating" })).toBeDefined();
  });
});
