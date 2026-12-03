/**
 * Whether the page can set the playback volume. iOS leaves it to the hardware buttons: setting
 * it does nothing and it always reads back 1.
 */
export function canSetVolume(): boolean {
  const probe = new Audio();
  probe.volume = 0.5;
  return probe.volume === 0.5;
}

/** The Audio Session API (Safari 16.4+), which TypeScript's DOM library does not declare yet. */
type AudioSessionNavigator = Navigator & { audioSession?: { type: "auto" | "playback" } };

/**
 * Tells the system what the page's sound is for. "playback" is media the listener came to hear,
 * whether the element plays it itself or through Web Audio (which on its own counts as ambient
 * sound); "auto" hands the choice back to the browser. Does nothing without the API.
 */
export function setAudioSessionType(type: "auto" | "playback"): void {
  const { audioSession } = navigator as AudioSessionNavigator;
  if (audioSession) audioSession.type = type;
}
