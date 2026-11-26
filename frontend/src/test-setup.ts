// Global stubs for the jsdom test environment. Node-env tests ignore this (no window).
if (typeof window !== "undefined") {
  if (!("matchMedia" in window)) {
    // Minimal stub — auto-animate only reads `.matches` for prefers-reduced-motion.
    Object.defineProperty(window, "matchMedia", {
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
