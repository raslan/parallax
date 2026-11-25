import { req } from "./client";
import type {
  ImageCompressEstimateRequest,
  ImageCompressEstimateResponse,
  ImageCompressStartRequest,
  ImageCompressStartResponse,
} from "@/types/imageCompress";

export const imageCompressApi = {
  /** `signal` aborts the request, so a superseded estimate stops costing the server work. */
  estimate: (body: ImageCompressEstimateRequest, signal?: AbortSignal) =>
    req<ImageCompressEstimateResponse>("/image-compress/estimate", {
      method: "POST",
      body: JSON.stringify(body),
      signal,
    }),

  start: (body: ImageCompressStartRequest) =>
    req<ImageCompressStartResponse>("/image-compress/start", {
      method: "POST",
      body: JSON.stringify(body),
    }),
};
