// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AudioEngine } from "./engine";
import { bindMediaSession } from "./mediaSession";
import { fakeAudio, fakeMediaSession, FakeMediaMetadata } from "./testFakes";

function setup() {
  const fake = fakeAudio();
  const engine = new AudioEngine(fake as unknown as HTMLAudioElement, null, (p) => `/f/${p}`);
  const session = fakeMediaSession();
  const unbind = bindMediaSession(
    engine,
    (path) => `title of ${path}`,
    session as unknown as MediaSession,
  );
  return { fake, engine, session, unbind };
}

/** The element learns the new file's length, as it does once its metadata arrives. */
function loaded(fake: ReturnType<typeof fakeAudio>, duration: number) {
  fake.duration = duration;
  fake.fire("loadedmetadata");
}

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal("MediaMetadata", FakeMediaMetadata);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("bindMediaSession", () => {
  it("titles the lock screen after each track", () => {
    const { engine, session } = setup();
    engine.setQueue(["a.mp3", "b.mp3"], 0, true);
    expect(session.metadata?.title).toBe("title of a.mp3");
    engine.next();
    expect(session.metadata?.title).toBe("title of b.mp3");
  });

  it("follows play and pause", () => {
    const { engine, session } = setup();
    engine.setQueue(["a.mp3"], 0, true);
    expect(session.playbackState).toBe("playing");
    engine.pause();
    expect(session.playbackState).toBe("paused");
  });

  it("drives the engine from the lock screen controls", () => {
    const { fake, engine, session } = setup();
    engine.setQueue(["a.mp3", "b.mp3"], 0, false);
    loaded(fake, 100);

    session.act("play");
    expect(fake.paused).toBe(false);
    session.act("pause");
    expect(fake.paused).toBe(true);
    session.act("nexttrack");
    expect(engine.currentPath).toBe("b.mp3");
    session.act("previoustrack");
    expect(engine.currentPath).toBe("a.mp3");

    loaded(fake, 100);
    session.act("seekto", { seekTime: 40 });
    expect(fake.currentTime).toBe(40);
    session.act("seekforward");
    expect(fake.currentTime).toBe(45);
    session.act("seekbackward");
    expect(fake.currentTime).toBe(40);
    session.act("seekforward", { seekOffset: 10 });
    expect(fake.currentTime).toBe(50);
    session.act("seekbackward", { seekOffset: 10 });
    expect(fake.currentTime).toBe(40);
  });

  it("reports the position when the length, the place or the speed changes", () => {
    const { fake, engine, session } = setup();
    engine.setQueue(["a.mp3"], 0, true);
    loaded(fake, 100);
    expect(session.position).toEqual({ duration: 100, position: 0, playbackRate: 1 });

    engine.seek(30);
    fake.fire("seeked");
    expect(session.position).toEqual({ duration: 100, position: 30, playbackRate: 1 });

    engine.setSpeed(1.5);
    expect(session.position).toEqual({ duration: 100, position: 30, playbackRate: 1.5 });
  });

  it("drops the last file's position until the next one knows its length", () => {
    const { fake, engine, session } = setup();
    engine.setQueue(["a.mp3", "b.mp3"], 0, true);
    loaded(fake, 100);
    fake.duration = Number.NaN;
    engine.next();
    expect(session.position).toBeNull();
  });

  it("empties the lock screen when the queue is cleared, even if a pause arrives late", () => {
    const { fake, engine, session } = setup();
    engine.setQueue(["a.mp3"], 0, true);
    loaded(fake, 100);
    engine.clear();
    fake.fire("pause"); // a real element queues its pause event
    expect(session.metadata).toBeNull();
    expect(session.playbackState).toBe("none");
    expect(session.position).toBeNull();
  });

  it("takes the media keys only while something is queued", () => {
    const { engine, session } = setup();
    // Nothing queued: the keys stay with whatever else is playing, such as a viewer video.
    expect(session.handlers.size).toBe(0);
    engine.setQueue(["a.mp3"], 0, true);
    const actions = [...session.handlers.keys()];
    expect(actions).toContain("play");
    expect(actions).toContain("pause");
    engine.clear();
    expect(session.handlers.size).toBe(0);
    engine.setQueue(["b.mp3"], 0, false);
    expect([...session.handlers.keys()]).toEqual(actions);
  });

  it("keeps the failed track's title, paused and with no position, so next still works", () => {
    const { fake, engine, session } = setup();
    engine.setQueue(["a.mp3", "b.mp3"], 0, true);
    loaded(fake, 100);
    fake.fire("error");
    expect(session.metadata?.title).toBe("title of a.mp3");
    expect(session.playbackState).toBe("paused");
    expect(session.position).toBeNull();
    session.act("nexttrack");
    expect(session.metadata?.title).toBe("title of b.mp3");
  });

  it("unbind removes the handlers, empties the lock screen and stops following", () => {
    const { engine, session, unbind } = setup();
    engine.setQueue(["a.mp3", "b.mp3"], 0, true);
    unbind();
    expect(session.handlers.size).toBe(0);
    expect(session.metadata).toBeNull();
    expect(session.playbackState).toBe("none");
    engine.next();
    expect(session.metadata).toBeNull();
  });

  it("binds the rest when the browser refuses an action", () => {
    const fake = fakeAudio();
    const engine = new AudioEngine(fake as unknown as HTMLAudioElement, null, (p) => p);
    const session = fakeMediaSession(["seekto"]);
    bindMediaSession(engine, (p) => p, session as unknown as MediaSession);
    engine.setQueue(["a.mp3"], 0, false);
    expect(session.handlers.has("play")).toBe(true);
    expect(session.handlers.has("seekforward")).toBe(true);
    expect(session.handlers.has("seekto")).toBe(false);
  });

  it("does nothing without a media session", () => {
    const engine = new AudioEngine(fakeAudio() as unknown as HTMLAudioElement, null, (p) => p);
    // jsdom has no navigator.mediaSession, so the default is "none".
    const unbind = bindMediaSession(engine, (p) => p);
    expect(() => {
      engine.setQueue(["a.mp3"], 0, true);
      engine.clear();
      unbind();
    }).not.toThrow();
  });
});
