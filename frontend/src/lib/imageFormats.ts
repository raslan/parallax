// HEIC, HEIF and AVIF are read but never written: Image Upscale saves them as JPEG.
// Mirrors `JPEG_OUTPUT_EXTENSIONS` in backend/app/services/upscale_plan.py.
const SAVED_AS_JPEG = new Set(["heic", "heif", "avif"]);

export function countConvertedToJpeg(files: { extension: string }[]): number {
  return files.filter((f) => SAVED_AS_JPEG.has(f.extension.replace(/^\./, "").toLowerCase()))
    .length;
}
