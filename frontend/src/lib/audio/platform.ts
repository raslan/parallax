/**
 * Whether the page can set the playback volume. iOS leaves it to the hardware buttons: setting
 * it does nothing and it always reads back 1.
 */
export function canSetVolume(): boolean {
  const probe = new Audio();
  probe.volume = 0.5;
  return probe.volume === 0.5;
}
