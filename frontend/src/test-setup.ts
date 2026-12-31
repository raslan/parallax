// Global stubs for the jsdom test environment. Node-env tests ignore this (no window).
if (typeof window !== "undefined") {
  // Testing Library's default 1 s wait for findBy*/waitFor is shorter than a typing debounce plus
  // a mocked query takes on a loaded machine (the full suite runs ~180 files in parallel), which
  // made correct tests fail now and then. A passing test never waits longer than it needs to.
  const { configure } = await import("@testing-library/react");
  configure({ asyncUtilTimeout: 5000 });

  // The open folder, filters and sort outlive a page on purpose; they must not outlive a test.
  const { beforeEach } = await import("vitest");
  const { reloadPlace } = await import("@/lib/place");
  const { resetJobFiles } = await import("@/lib/jobFilesStore");
  beforeEach(() => {
    sessionStorage.clear();
    reloadPlace();
    resetJobFiles();
  });

  if (!("matchMedia" in window)) {
    // Minimal stub — auto-animate only reads `.matches` for prefers-reduced-motion.
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: () => ({
        matches: false,
        media: "",
        onchange: null,
        addEventListener() {},
        removeEventListener() {},
        addListener() {},
        removeListener() {},
        dispatchEvent() {
          return false;
        },
      }),
    });
  }
}

if (typeof HTMLMediaElement !== "undefined") {
  // jsdom does not implement media playback and logs "Not implemented" for each call; tests that
  // care about playback use a fake element (lib/audio/testFakes.ts).
  Object.assign(HTMLMediaElement.prototype, {
    play: () => Promise.resolve(),
    pause() {},
    load() {},
  });
}

if (!("EventSource" in globalThis)) {
  // useJobsFeed opens an SSE stream on mount; tests never assert on it.
  class MockEventSource {
    onmessage: ((e: MessageEvent) => void) | null = null;
    onerror: (() => void) | null = null;
    close() {}
  }
  // @ts-expect-error assigning a minimal stub
  globalThis.EventSource = MockEventSource;
}
