import type { Job } from "@/types/job";
import type { JobFile } from "@/types/jobFile";

const TYPE_LABEL: Record<string, string> = {
  scan: "Scan",
  image_scan: "Image scan",
  image_duplicates: "Image pHash",
  image_content_scan: "Content scan",
  phash_scan: "pHash scan",
  transcode: "Transcode",
  duplicates: "Duplicate scan",
  subtitle_search: "Subtitle search",
  subtitle_download: "Subtitle download",
  subtitle_sync: "Subtitle sync",
  model_download: "Model download",
  pack_download: "Language pack",
  subtitle_translate: "Subtitle translation",
  subtitle_generate: "Speech-to-text",
  nvidia_package: "NVIDIA package",
  compress: "Compress",
  audio_scan: "Audio scan",
  audio_compress: "Audio Compress",
  audio_toolbox: "Audio Toolbox",
  audio_duplicates: "Audio Duplicates",
  toolbox_fix: "Toolbox fix",
  splice_merge: "Splice",
  image_upscale: "Image Upscale",
  image_compress: "Image Compress",
  thumbnail_warm: "Generating thumbnails",
  observatory_scan: "Observatory scan",
  observatory_peaks: "Observatory waveforms",
  folder_merge: "Folder merge",
  audio_tracks: "Audio tracks",
  // Stat-only kind: files removed by Cleanup, duplicates or image delete (no queue job).
  delete: "Cleanup",
};

/** @public For the test that every type has its words. */
export const JOB_TYPES = Object.keys(TYPE_LABEL);

/**
 * Human label for a job type; falls back to the raw type string. `settings` is the job's JSON
 * parameters: an Observatory scan queued by "Refresh data" carries `refresh: true` and reads
 * as a refresh.
 */
export function jobLabel(type: string, settings?: string | null): string {
  if (type === "observatory_scan" && settings) {
    try {
      if ((JSON.parse(settings) as { refresh?: unknown }).refresh === true) {
        return "Observatory refresh";
      }
    } catch {
      // Not JSON: it is an ordinary scan.
    }
  }
  return TYPE_LABEL[type] ?? type;
}

/** What to say of a job that finished, from the files it worked on (none, if it lists none). */
export function finishedMessage(
  job: Pick<Job, "type">,
  files: readonly JobFile[],
): { text: string; warning: boolean } {
  const failed = files.filter((f) => f.state === "failed").length;
  const text = `${jobLabel(job.type)} finished`;
  if (failed === 0) return { text, warning: false };
  return {
    text: `${text}: ${failed.toLocaleString()} of ${files.length.toLocaleString()} failed`,
    warning: true,
  };
}

const ACTIVE = new Set(["running", "pending"]);
// Housekeeping that runs on its own after scans; a "finished" toast for it is noise.
const SILENT_TYPES = new Set(["thumbnail_warm", "observatory_peaks"]);

/**
 * Jobs that went from running/pending (in `prev`) to completed in `jobs`. A job
 * not in `prev` at all (the first load, or one created and finished between
 * ticks) is ignored, so opening the app never replays old completions.
 */
export function newlyCompleted(prev: ReadonlyMap<number, string>, jobs: readonly Job[]): Job[] {
  return jobs.filter(
    (j) =>
      j.status === "completed" && !SILENT_TYPES.has(j.type) && ACTIVE.has(prev.get(j.id) ?? ""),
  );
}
