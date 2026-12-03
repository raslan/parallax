import { req } from "./client";
import { playsHev1 } from "@/lib/videoSupport";
import type { StreamPrepareStatus } from "@/types/stream";

export const streamApi = {
  prepare: (path: string) =>
    req<StreamPrepareStatus>("/stream/prepare", {
      method: "POST",
      body: JSON.stringify({ path, plays_hev1: playsHev1() }),
    }),
  status: (path: string) =>
    req<StreamPrepareStatus>(
      `/stream/prepare-status?path=${encodeURIComponent(path)}&plays_hev1=${playsHev1()}`,
    ),
};
