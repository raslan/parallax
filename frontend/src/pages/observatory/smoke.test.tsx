// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router";
import { ObservatoryLayout } from "@/components/observatory/ObservatoryLayout";
import { AudioEngine } from "@/lib/audio/engine";
import { fakeAudio } from "@/lib/audio/testFakes";
import { fileUrl } from "@/lib/observatoryMedia";
import { mockObservatoryApi } from "@/test/mockObservatoryApi";
import { Audio } from "./Audio";
import { Folders } from "./Folders";

mockObservatoryApi();

const SIZE_PROPS = ["clientWidth", "offsetWidth", "clientHeight", "offsetHeight"] as const;
const saved = new Map<string, PropertyDescriptor | undefined>();
const savedScrollIntoView = Element.prototype.scrollIntoView;

afterAll(() => {
  vi.unstubAllGlobals();
  for (const prop of SIZE_PROPS) {
    const d = saved.get(prop);
    if (d) Object.defineProperty(HTMLElement.prototype, prop, d);
    else Reflect.deleteProperty(HTMLElement.prototype, prop);
  }
  Element.prototype.scrollIntoView = savedScrollIntoView;
});

beforeAll(() => {
  for (const prop of SIZE_PROPS) {
    saved.set(prop, Object.getOwnPropertyDescriptor(HTMLElement.prototype, prop));
  }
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
  const engine = new AudioEngine(fakeAudio() as unknown as HTMLAudioElement, null, (p) =>
    fileUrl(p, 1),
  );
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route element={<ObservatoryLayout engine={engine} />}>
            <Route path="/observatory/folders" element={<Folders />} />
            <Route path="/observatory/audio" element={<Audio />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("Observatory render smoke", () => {
  it.each([
    ["Folders", "/observatory/folders?path=Travel%2FJapan%202023", "Japan 2023"],
    ["Audio", "/observatory/audio?path=Audio%2FField%20recordings", "Field recordings"],
  ])("%s mounts in the shell with its folder heading and no console errors", async (_n, url, h) => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    mount(url);
    expect(screen.getByRole("main")).toBeTruthy();
    expect(await screen.findByRole("heading", { name: h }, { timeout: 4000 })).toBeTruthy();
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
  });
});
