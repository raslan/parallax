import type { Job } from "@/types/job";

/** Mirrors `GPU_FAILED_PREFIX` in backend/app/services/retry_cpu.py. */
const GPU_FAILED_PREFIX = "GPU encode failed";

/**
 * The source paths a job recorded as GPU-failed, read from its `settings` JSON. Tolerant of a
 * missing, malformed or unexpected blob: anything unrecognised reads as "no failures".
 */
export function gpuFailedPaths(job: Job | null | undefined): string[] {
  if (!job?.settings) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(job.settings);
  } catch {
    return [];
  }
  if (typeof parsed !== "object" || parsed === null) return [];
  const paths = (parsed as { gpu_failed?: unknown }).gpu_failed;
  if (!Array.isArray(paths)) return [];
  return paths.filter((p): p is string => typeof p === "string" && p.length > 0);
}

/**
 * Whether a job should offer **Retry with CPU**: it recorded failed files, or it is a failed
 * job whose error carries the GPU marker (Splice, whose whole job fails on one output).
 */
export function canRetryCpu(job: Job | null | undefined): boolean {
  if (!job) return false;
  if (gpuFailedPaths(job).length > 0) return true;
  return job.status === "failed" && !!job.error?.startsWith(GPU_FAILED_PREFIX);
}
