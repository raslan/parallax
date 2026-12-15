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

/** The banner for a finished job, from the counts the runner stores in its `settings`. */
export function audioCompressDoneLabel(settings: string | null | undefined): string {
  let counts: { compressed?: number; skipped?: number } = {};
  try {
    counts = JSON.parse(settings ?? "{}") as typeof counts;
  } catch {
    // unreadable settings: the plain label
  }
  const { compressed = 0, skipped = 0 } = counts;
  if (!skipped) return "Compression complete";
  if (!compressed) return "Nothing to compress: every file was already at the target";
  return `Compression complete: ${skipped} already at the target, left as ${
    skipped === 1 ? "it was" : "they were"
  }`;
}
