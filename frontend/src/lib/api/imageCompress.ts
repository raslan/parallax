import { req } from "./client";
import type {
  ImageCompressEstimateRequest,
  ImageCompressEstimateResponse,
  ImageCompressStartRequest,
  ImageCompressStartResponse,
} from "@/types/imageCompress";

/** @public Used by the Image Compress page (Task 8); remove this tag then. */
export const imageCompressApi = {
  estimate: (body: ImageCompressEstimateRequest) =>
    req<ImageCompressEstimateResponse>("/image-compress/estimate", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  start: (body: ImageCompressStartRequest) =>
    req<ImageCompressStartResponse>("/image-compress/start", {
      method: "POST",
      body: JSON.stringify(body),
    }),
};
