// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AudioEngine } from "./engine";
import { AUDIO_PREFS_KEY } from "./prefs";
import { FakeAudioContext, fakeAudio } from "./testFakes";

function setup(withContext = true) {
  const fake = fakeAudio();
  FakeAudioContext.instances = [];
  const engine = new AudioEngine(
    fake as unknown as HTMLAudioElement,
    withContext ? () => new FakeAudioContext() as unknown as AudioContext : null,
    (p) => `/f/${p}`,
  );
  return { fake, engine };
}

beforeEach(() => {
  localStorage.clear();
});

describe("AudioEngine", () => {
  it("loads through the url builder and autoplays", () => {
    const { fake, engine } = setup();
    engine.load("a/b.mp3", true);
    expect(fake.src).toBe("/f/a/b.mp3");
    expect(fake.paused).toBe(false);
  });

  it("skip clamps to [0, duration]", () => {
    const { fake, engine } = setup();
    fake.duration = 100;
    fake.currentTime = 3;
    engine.skip(-5);
    expect(fake.currentTime).toBe(0);
    fake.currentTime = 98;
    engine.skip(5);
    expect(fake.currentTime).toBe(99); // duration minus the 1 s tail: a skip never lands on the end
    fake.currentTime = 10;
    engine.skip(5);
    expect(fake.currentTime).toBe(15);
  });

  it("builds the limiter graph for boost 500 and leaves 100 alone", () => {
    const { engine } = setup();
    expect(engine.setBoost(100)).toBe(true);
    expect(FakeAudioContext.instances).toHaveLength(0);
    expect(engine.setBoost(500)).toBe(true);
    const ctx = FakeAudioContext.instances[0]!;
    expect(ctx.chain).toEqual(["source->gain", "gain->limiter", "limiter->destination"]);
    expect(ctx.gain.gain.value).toBe(5);
    expect(ctx.limiter.threshold.value).toBe(-2);
    expect(ctx.limiter.knee.value).toBe(0);
    expect(ctx.limiter.ratio.value).toBe(20);
    expect(ctx.limiter.attack.value).toBe(0.003);
    expect(ctx.limiter.release.value).toBe(0.1);
    expect(ctx.resumes).toBeGreaterThan(0);
    engine.setBoost(100);
    expect(ctx.gain.gain.value).toBe(1);
    expect(FakeAudioContext.instances).toHaveLength(1);
  });

  it("snaps boost to 10 percent steps within 100..500 and reports no Web Audio", () => {
    const { engine } = setup();
    engine.setBoost(247);
    expect(engine.boost).toBe(250);
    engine.setBoost(900);
    expect(engine.boost).toBe(500);
    const none = setup(false).engine;
    expect(none.setBoost(200)).toBe(false);
    expect(none.boost).toBe(100);
  });

  it("resets the boost when a different file loads", () => {
    const { engine } = setup();
    engine.setQueue(["a", "b"], 0, false);
    engine.setBoost(300);
    engine.next();
    expect(engine.boost).toBe(100);
  });

  it("repeat queue wraps at the end, off stops, one restarts", () => {
    const { fake, engine } = setup();
    const ended = vi.fn();
    engine.on("ended", ended);
    engine.setQueue(["a", "b"], 1, true);

    engine.setRepeat("off");
    fake.fire("ended");
    expect(engine.index).toBe(1);
    expect(ended).toHaveBeenCalledTimes(1);

    engine.setRepeat("queue");
    fake.fire("ended");
    expect(engine.index).toBe(0);
    expect(fake.src).toBe("/f/a");

    engine.setRepeat("one");
    fake.duration = 60;
    fake.currentTime = 59;
    fake.fire("ended");
    expect(engine.index).toBe(0);
    expect(fake.currentTime).toBe(0);
    expect(fake.paused).toBe(false);
  });

  it("takes a length the browser corrects later, without playing", () => {
    const { fake, engine } = setup();
    const seen: number[] = [];
    const onDuration = vi.fn();
    engine.registerSink((_position, duration) => seen.push(duration));
    engine.on("duration", onDuration);
    engine.load("a", false);
    fake.duration = 313;
    fake.fire("loadedmetadata");
    fake.duration = 900;
    fake.fire("durationchange");
    expect(seen.at(-1)).toBe(900);
    expect(onDuration).toHaveBeenCalledTimes(2);
  });

  it("names the entry that comes after the playing one", () => {
    const { engine } = setup();
    expect(engine.upcoming()).toBeNull();
    engine.setQueue(["a", "b"], 0, false);
    expect(engine.upcoming()).toBe("b");
    engine.next();
    expect(engine.upcoming()).toBeNull();
    engine.setRepeat("queue");
    expect(engine.upcoming()).toBe("a");
    engine.setQueue(["a"], 0, false);
    expect(engine.upcoming()).toBeNull();
  });

  it("advances to the next entry on ended while one remains", () => {
    const { fake, engine } = setup();
    engine.setQueue(["a", "b", "c"], 0, true);
    fake.fire("ended");
    expect(engine.index).toBe(1);
    expect(fake.src).toBe("/f/b");
  });

  it("persists speed, repeat and volume and applies them to a new engine", () => {
    const { fake, engine } = setup();
    engine.setSpeed(1.5);
    engine.setRepeat("queue");
    engine.setVolume(40);
    expect(fake.playbackRate).toBe(1.5);
    expect(fake.defaultPlaybackRate).toBe(1.5);
    expect(fake.volume).toBeCloseTo(0.4);
    expect(JSON.parse(localStorage.getItem(AUDIO_PREFS_KEY) ?? "{}")).toEqual({
      volume: 40,
      speed: 1.5,
      repeat: "queue",
    });
    const next = setup();
    expect(next.engine.speed).toBe(1.5);
    expect(next.fake.playbackRate).toBe(1.5);
    expect(next.engine.repeat).toBe("queue");
    expect(next.engine.volume).toBe(40);
  });

  it("ignores speeds outside the list and corrupt stored prefs", () => {
    localStorage.setItem(AUDIO_PREFS_KEY, "{not json");
    const { engine } = setup();
    expect(engine.speed).toBe(1);
    engine.setSpeed(3);
    expect(engine.speed).toBe(1);
  });

  it("emits error with the loaded path and pause when play is rejected", async () => {
    const { fake, engine } = setup();
    const onErr = vi.fn();
    const onPause = vi.fn();
    engine.on("error", onErr);
    engine.on("pause", onPause);
    engine.load("x.mp3", false);
    fake.fire("error");
    expect(onErr).toHaveBeenCalledWith("x.mp3");
    fake.play = () => Promise.reject(new DOMException("blocked", "NotAllowedError"));
    engine.play();
    await Promise.resolve();
    await Promise.resolve();
    expect(onPause).toHaveBeenCalledTimes(1);
  });

  it("ignores NaN boost and volume", () => {
    const { fake, engine } = setup();
    engine.setBoost(Number.NaN);
    expect(engine.boost).toBe(100);
    engine.setVolume(40);
    engine.setVolume(Number.NaN);
    expect(engine.volume).toBe(40);
    expect(fake.volume).toBeCloseTo(0.4);
  });

  it("dispose closes the context, detaches the element listeners and a fresh engine can boost", () => {
    const { fake, engine } = setup();
    engine.setBoost(300);
    const ctx = FakeAudioContext.instances[0]!;
    engine.dispose();
    expect(ctx.closed).toBe(true);
    expect([...fake.listeners.values()].every((set) => set.size === 0)).toBe(true);
    const again = new AudioEngine(
      fake as unknown as HTMLAudioElement,
      () => new FakeAudioContext() as unknown as AudioContext,
    );
    expect(again.setBoost(200)).toBe(true);
    expect(FakeAudioContext.instances).toHaveLength(2);
    expect(FakeAudioContext.instances[1]!.gain.gain.value).toBe(2);
  });

  describe("the system audio session", () => {
    const audioSession = { type: "auto" };

    beforeEach(() => {
      audioSession.type = "auto";
      Object.defineProperty(navigator, "audioSession", {
        configurable: true,
        value: audioSession,
      });
    });

    afterEach(() => {
      Reflect.deleteProperty(navigator, "audioSession");
      vi.restoreAllMocks();
    });

    it("is declared as playback before the element starts, not before there is a play", () => {
      const { fake, engine } = setup();
      engine.load("a.mp3", false);
      expect(audioSession.type).toBe("auto");
      let atPlay = "";
      fake.play = () => {
        atPlay = audioSession.type;
        return Promise.resolve();
      };
      engine.play();
      expect(atPlay).toBe("playback");
    });

    it("is handed back when the queue is cleared and when the engine goes", () => {
      const { engine } = setup();
      engine.setQueue(["a"], 0, true);
      engine.clear();
      expect(audioSession.type).toBe("auto");
      engine.setQueue(["a"], 0, true);
      engine.dispose();
      expect(audioSession.type).toBe("auto");
    });
  });

  describe("coming back to the page", () => {
    const show = (state: DocumentVisibilityState) => {
      vi.spyOn(document, "visibilityState", "get").mockReturnValue(state);
      document.dispatchEvent(new Event("visibilitychange"));
    };

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it("resumes the boost context while the file plays, since iOS leaves it interrupted", () => {
      const { engine } = setup();
      engine.setQueue(["a"], 0, true);
      engine.setBoost(200);
      const ctx = FakeAudioContext.instances[0]!;
      const before = ctx.resumes;
      show("hidden");
      expect(ctx.resumes).toBe(before);
      show("visible");
      expect(ctx.resumes).toBe(before + 1);
    });

    it("leaves a paused or disposed engine's context alone", () => {
      const { engine } = setup();
      engine.setQueue(["a"], 0, true);
      engine.setBoost(200);
      const ctx = FakeAudioContext.instances[0]!;
      engine.pause();
      const before = ctx.resumes;
      show("visible");
      expect(ctx.resumes).toBe(before);
      engine.dispose();
      show("visible");
      expect(ctx.resumes).toBe(before);
    });
  });

  it("prev restarts past 3 seconds, else goes back", () => {
    const { fake, engine } = setup();
    engine.setQueue(["a", "b"], 1, true);
    fake.currentTime = 10;
    engine.prev();
    expect(engine.index).toBe(1);
    expect(fake.currentTime).toBe(0);
    engine.prev();
    expect(engine.index).toBe(0);
  });
});
