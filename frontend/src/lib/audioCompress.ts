/** Estimated compressed size in bytes: bitrate × duration + 2% container overhead. */
export function estimateAudioSize(
  durationS: number | null | undefined,
  bitrateKbps: number,
): number {
  if (!durationS || durationS <= 0) return 0;
  return Math.floor(((durationS * bitrateKbps * 1000) / 8) * 1.02);
}

/** Percent smaller the estimate is vs the source, floored at 0, one decimal. */
export function audioSavingsPct(sourceBytes: number, estBytes: number): number {
  if (!sourceBytes) return 0;
  return Math.max(0, Math.round((1 - estBytes / sourceBytes) * 1000) / 10);
}
