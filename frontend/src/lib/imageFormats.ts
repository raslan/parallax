import { countConverted } from "./imageCompress";

// HEIC, HEIF and AVIF are read but never written: Image Upscale and Compress ("same") save them as JPEG.
export function countConvertedToJpeg(files: { extension: string }[]): number {
  return countConverted(files, "same");
}
