import { req } from "./client";
import type { Job, JobLog } from "@/types/job";
import type { JobFiles } from "@/types/jobFile";

export const jobsApi = {
  getJobs: (limit = 50) => req<Job[]>(`/jobs?limit=${limit}`),
  getJob: (id: number) => req<Job>(`/jobs/${id}`),
  getJobFiles: (id: number) => req<JobFiles>(`/jobs/${id}/files`),
  cancelJob: (id: number) => req<{ message: string }>(`/jobs/${id}/cancel`, { method: "POST" }),
  retryCpu: (id: number) => req<{ job_id: number }>(`/jobs/${id}/retry-cpu`, { method: "POST" }),
  getJobLogs: (id: number) => req<JobLog[]>(`/jobs/${id}/logs`),
  jobsStreamUrl: () => `/api/jobs/stream`,
  clearJobHistory: () => req<void>("/jobs/history", { method: "DELETE" }),
};
