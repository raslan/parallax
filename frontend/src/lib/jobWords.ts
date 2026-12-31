import { jobLabel } from "@/lib/jobs";
import type { Job } from "@/types/job";

const DOING: Record<string, string> = {
  scan: "Scanning",
  image_scan: "Scanning images",
  audio_scan: "Scanning audio",
  image_duplicates: "Reading images",
  image_content_scan: "Checking content",
  phash_scan: "Reading videos",
  duplicates: "Reading videos",
  audio_duplicates: "Reading audio",
  transcode: "Transcoding",
  subtitle_search: "Finding subtitles",
  subtitle_download: "Downloading subtitles",
  subtitle_sync: "Syncing subtitles",
  subtitle_translate: "Translating subtitles",
  subtitle_generate: "Transcribing",
  model_download: "Downloading a model",
  pack_download: "Downloading a language",
  nvidia_package: "Installing NVIDIA support",
  compress: "Compressing",
  audio_compress: "Compressing",
  image_compress: "Compressing",
  toolbox_fix: "Fixing",
  audio_toolbox: "Fixing",
  splice_merge: "Merging",
  image_upscale: "Upscaling",
  thumbnail_warm: "Making thumbnails",
  observatory_scan: "Scanning",
  observatory_peaks: "Drawing waveforms",
  folder_merge: "Moving files",
  audio_tracks: "Changing audio tracks",
};

/** What a job of this type is doing to a file: "Compressing". */
export const doingWord = (type: string): string => DOING[type] ?? jobLabel(type);

/** What is running, in words for the header. `short` is for a narrow one; null when nothing is. */
export function jobWords(jobs: readonly Job[]): { long: string; short: string } | null {
  const running = jobs.filter((j) => j.status === "running");
  const waiting = jobs.filter((j) => j.status === "pending").length;
  const [job] = running;
  if (!job) {
    if (waiting === 0) return null;
    return {
      long: `${waiting} job${waiting === 1 ? "" : "s"} waiting`,
      short: `${waiting} waiting`,
    };
  }
  const after = waiting > 0 ? `, ${waiting} waiting` : "";
  if (running.length > 1) {
    return { long: `${running.length} jobs running${after}`, short: `${running.length} jobs` };
  }
  const doing = doingWord(job.type);
  if (job.total_files > 1) {
    const at = `${Math.min(job.processed_files + 1, job.total_files).toLocaleString()} of ${job.total_files.toLocaleString()}`;
    return { long: `${doing} ${at}${after}`, short: at };
  }
  const percent = `${Math.round(job.progress)}%`;
  return { long: `${doing}, ${percent}${after}`, short: percent };
}
