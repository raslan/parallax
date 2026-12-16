import { req } from "./client";
import type { SpliceMergeRequest, SplicePreflight, SplicePreflightRequest } from "@/types/splice";

export const spliceApi = {
  preflight: (body: SplicePreflightRequest) =>
    req<SplicePreflight>("/splice/preflight", { method: "POST", body: JSON.stringify(body) }),
  merge: (body: SpliceMergeRequest) =>
    req<{ job_id: number }>("/splice/merge", { method: "POST", body: JSON.stringify(body) }),
};
