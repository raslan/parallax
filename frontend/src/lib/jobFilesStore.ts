import type { CatalogueKind } from "@/types/catalogue";
import type { FileJob, JobFile, JobFiles } from "@/types/jobFile";
import type { Job } from "@/types/job";

/**
 * What the visit's jobs do to each file. One store for the app, fed by the jobs feed, and read by
 * each file card on its own (`useFileJob`), so a tick of progress redraws only that card.
 */

type Tracked = {
  type: string;
  active: boolean;
  undoable: boolean;
  kind: CatalogueKind | null;
  files: JobFile[];
  progress: Record<string, number>;
  /** What the last read was for; a different one means a file moved on. */
  mark: string;
  readAt: number;
  timer: ReturnType<typeof setTimeout> | null;
};

const ACTIVE = new Set(["running", "pending"]);
/** Reading a long list again for every file of a fast job would be a request per tick. */
const MS_PER_FILE = 2;

const tracked = new Map<number, Tracked>();
const listeners = new Set<() => void>();
let byPath = new Map<string, FileJob>();
let busyById = new Map<string, FileJob>();
let busyIds: Record<CatalogueKind, ReadonlySet<number>> = noneBusy();
let ended: readonly number[] = [];

function noneBusy(): Record<CatalogueKind, ReadonlySet<number>> {
  return { video: new Set(), audio: new Set(), image: new Set() };
}

const key = (kind: CatalogueKind, of: string | number) => `${kind}|${of}`;

const same = (a: FileJob | undefined, b: FileJob) =>
  a !== undefined &&
  a.jobId === b.jobId &&
  a.phase === b.phase &&
  a.progress === b.progress &&
  a.error === b.error &&
  a.undoable === b.undoable &&
  a.after?.size === b.after?.size;

function describe(jobId: number, job: Tracked, f: JobFile): FileJob | null {
  const fraction = job.progress[f.id];
  const phase = f.state === "queued" && fraction !== undefined ? "running" : f.state;
  const going = phase === "queued" || phase === "running";
  // The job is over and this file was never finished: nothing happened to it.
  if (going && !job.active) return null;
  return {
    jobId,
    type: job.type,
    path: f.path,
    phase,
    progress: phase === "running" ? (fraction ?? 0) : undefined,
    error: f.error ?? undefined,
    before: { size: f.size, codec: f.codec },
    after: f.result_size === null ? undefined : { size: f.result_size },
    undoable: phase === "done" && job.undoable,
  };
}

function rebuild() {
  const paths = new Map<string, FileJob>();
  const busy = new Map<string, FileJob>();
  const ids = { video: new Set<number>(), audio: new Set<number>(), image: new Set<number>() };
  // A later job's word on a file replaces an earlier one's.
  for (const [jobId, job] of [...tracked].sort(([a], [b]) => a - b)) {
    if (!job.kind) continue;
    for (const f of job.files) {
      const said = describe(jobId, job, f);
      if (!said) continue;
      const at = key(job.kind, f.path);
      const before = byPath.get(at);
      const entry = before && same(before, said) ? before : said;
      paths.set(at, entry);
      // Its file may have a new extension, and with it a new id.
      if (f.result_path) paths.set(key(job.kind, f.result_path), entry);
      if (said.phase === "queued" || said.phase === "running") {
        busy.set(key(job.kind, f.id), entry);
        ids[job.kind].add(f.id);
      }
    }
  }
  byPath = paths;
  busyById = busy;
  const next = { ...busyIds };
  for (const kind of ["video", "audio", "image"] as const) {
    const was = busyIds[kind];
    const unchanged = was.size === ids[kind].size && [...ids[kind]].every((id) => was.has(id));
    if (!unchanged) next[kind] = ids[kind];
  }
  busyIds = next;
  listeners.forEach((l) => l());
}

const markOf = (j: Job) =>
  `${j.status}|${j.processed_files}|${Object.keys(j.file_progress ?? {}).join()}`;

/** Whether `now` has a figure that `was` does not. */
const movedOn = (was: Record<string, number>, now: Record<string, number> | undefined) =>
  Object.entries(now ?? {}).some(([id, fraction]) => was[id] !== fraction);

function keepsOriginals(settings: string | null | undefined): boolean {
  try {
    const kept = JSON.parse(settings ?? "null") as {
      keep_original?: unknown;
      replace?: unknown;
    } | null;
    // An upscale that does not replace the image makes a copy, and moved nothing.
    return kept?.keep_original === true && kept.replace !== false;
  } catch {
    return false;
  }
}

/**
 * Takes the jobs as the feed knows them, and reads a job's files (`read`) when it appears, when
 * one of its files is done and when it ends. `onEnd` is called for each job that ended.
 */
export function followJobs(
  jobs: readonly Job[],
  read: (jobId: number) => Promise<JobFiles>,
  onEnd: (jobId: number) => void,
) {
  let changed = false;
  for (const j of jobs) {
    const active = ACTIVE.has(j.status);
    let job = tracked.get(j.id);
    if (!job || (active && !job.active)) {
      if (!active) continue; // it ended before this visit
      // An id can come back after the history was cleared: it is another job.
      if (job?.timer) clearTimeout(job.timer);
      job = {
        type: j.type,
        active,
        undoable: false,
        kind: null,
        files: [],
        progress: {},
        mark: "",
        readAt: 0,
        timer: null,
      };
      tracked.set(j.id, job);
    }
    const undoable = keepsOriginals(j.settings);
    if (undoable && !job.undoable) {
      job.undoable = true;
      changed = true;
    }
    if (active && movedOn(job.progress, j.file_progress)) {
      // A file that left the list keeps its last figure until its result is read.
      job.progress = { ...job.progress, ...j.file_progress };
      changed = true;
    }
    if (job.active && !active) {
      job.active = false;
      ended = [...ended, j.id];
      changed = true;
      onEnd(j.id);
    }
    const mark = markOf(active ? j : { ...j, file_progress: undefined });
    if (mark !== job.mark && (active || job.mark !== "ended")) {
      job.mark = active ? mark : "ended";
      schedule(j.id, job, read);
    }
  }
  if (changed) rebuild();
}

function schedule(jobId: number, job: Tracked, read: (jobId: number) => Promise<JobFiles>) {
  if (job.timer) return;
  const wait = Math.max(0, job.readAt + job.files.length * MS_PER_FILE - Date.now());
  job.timer = setTimeout(() => {
    const marked = job.mark;
    void read(jobId)
      .then((answer) => {
        if (tracked.get(jobId) !== job) return;
        job.kind = answer.kind;
        job.files = answer.files;
        rebuild();
      })
      .catch(() => {
        // The next change reads it again.
      })
      .finally(() => {
        job.readAt = Date.now();
        job.timer = null;
        if (job.mark !== marked) schedule(jobId, job, read);
      });
  }, wait);
}

/** The file was put back: forget what the job made of it. */
export function forgetFileJob(job: FileJob) {
  const of = tracked.get(job.jobId);
  if (!of) return;
  of.files = of.files.filter((f) => f.path !== job.path);
  rebuild();
}

export function subscribeJobFiles(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const fileJobOf = (kind: CatalogueKind, id: number, path: string): FileJob | undefined =>
  busyById.get(key(kind, id)) ?? byPath.get(key(kind, path));

export const busyFileIds = (kind: CatalogueKind): ReadonlySet<number> => busyIds[kind];

/** A waiting or running job holds the file. */
export const isBusy = (job: FileJob | undefined) =>
  job?.phase === "queued" || job?.phase === "running";

/** The jobs that ended during this visit, oldest first. */
export const endedJobIds = (): readonly number[] => ended;

/** Whether some file of the job says itself what went wrong. */
export const jobHasFileErrors = (jobId: number): boolean =>
  tracked.get(jobId)?.files.some((f) => f.state === "failed") ?? false;

/** @public Tests only. */
export function resetJobFiles() {
  for (const job of tracked.values()) if (job.timer) clearTimeout(job.timer);
  tracked.clear();
  byPath = new Map();
  busyById = new Map();
  busyIds = noneBusy();
  ended = [];
  listeners.forEach((l) => l());
}
