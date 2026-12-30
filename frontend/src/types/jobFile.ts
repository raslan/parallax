import type { CatalogueKind } from "@/types/catalogue";

/** One file of a job, as `GET /jobs/{id}/files` lists it. */
export interface JobFile {
  id: number;
  path: string;
  state: "queued" | "running" | "done" | "skipped" | "failed";
  size: number;
  codec: string | null;
  result_path: string | null;
  result_size: number | null;
  /** Why it failed, or why it was left as it was. */
  error: string | null;
}

export interface JobFiles {
  /** Null for a job that does not work on chosen files. */
  kind: CatalogueKind | null;
  files: JobFile[];
}

/** What a job is doing to a file, or did during this visit. */
export interface FileJob {
  jobId: number;
  /** The job's type. */
  type: string;
  path: string;
  phase: JobFile["state"];
  /** 0 to 1, while running. */
  progress?: number;
  error?: string;
  before: { size: number; codec: string | null };
  after?: { size: number };
  /** The original was kept, so it can be put back. */
  undoable: boolean;
}
