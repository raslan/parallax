import { req } from "./client";
import type {
  ImageCompressEstimateRequest,
  ImageCompressEstimateResponse,
  ImageCompressStartRequest,
  ImageCompressStartResponse,
} from "@/types/imageCompress";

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
