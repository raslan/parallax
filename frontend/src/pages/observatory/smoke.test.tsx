// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router";
import { ObservatoryLayout } from "@/components/observatory/ObservatoryLayout";
import { observatoryApi } from "@/lib/api";
import { AudioEngine } from "@/lib/audio/engine";
import { fakeAudio } from "@/lib/audio/testFakes";
import { Audio } from "./Audio";
import { Library } from "./Library";

beforeAll(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  // jsdom has no layout: give every element a 1000 x 600 box.
  for (const prop of ["clientWidth", "offsetWidth"]) {
    Object.defineProperty(HTMLElement.prototype, prop, { configurable: true, value: 1000 });
  }
  for (const prop of ["clientHeight", "offsetHeight"]) {
    Object.defineProperty(HTMLElement.prototype, prop, { configurable: true, value: 600 });
  }
  Element.prototype.scrollIntoView = () => {};
});

afterEach(cleanup);

function mount(path: string) {
  const engine = new AudioEngine(
    fakeAudio() as unknown as HTMLAudioElement,
    null,
    observatoryApi.fileUrl,
  );
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route element={<ObservatoryLayout engine={engine} />}>
            <Route path="/observatory" element={<Library />} />
            <Route path="/observatory/audio" element={<Audio />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("Observatory render smoke", () => {
  it.each([
    ["Library", "/observatory?path=Travel%2FJapan%202023", "Japan 2023"],
    ["Audio", "/observatory/audio?path=Audio%2FField%20recordings", "Field recordings"],
  ])("%s mounts in the shell with its folder heading and no console errors", async (_n, url, h) => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    mount(url);
    expect(screen.getByRole("main")).toBeTruthy();
    expect(await screen.findByRole("heading", { name: h })).toBeTruthy();
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
  });
});
