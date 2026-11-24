export type ImageCompressFormat = "same" | "jpeg" | "webp" | "png";
export type ImageCompressLivePhotos = "keep_clip" | "skip" | "remove_motion";

export interface ImageCompressEstimateRequest {
  file_ids: number[];
  format: ImageCompressFormat;
  quality: number;
  max_resolution: number | null;
  strip_metadata: boolean;
}

interface ImageCompressSample {
  id: number;
  group: string;
  size_in: number;
  size_out: number;
}

interface ImageCompressGroupEstimate {
  sampled: number;
  files: number;
  /** Original bytes of the sampled files only. */
  size_in: number;
  /** Result bytes of the sampled files only. */
  size_out: number;
  estimated: boolean;
}

export interface ImageCompressEstimateResponse {
  samples: ImageCompressSample[];
  groups: Record<string, ImageCompressGroupEstimate>;
  budget_exhausted: boolean;
}

export interface ImageCompressStartRequest extends ImageCompressEstimateRequest {
  keep_original: boolean;
  live_photos: ImageCompressLivePhotos;
}

interface ImageCompressSkipped {
  id: number;
  reason: string;
}

export interface ImageCompressStartResponse {
  job_id: number;
  skipped: ImageCompressSkipped[];
}
