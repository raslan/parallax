import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { compressApi, qk } from "@/lib/api";
import { FORMAT_LABEL } from "@/lib/imageCompress";
import type { ImageCompressFormat } from "@/types/imageCompress";

/** The Image Compress page's options and the resolution presets the server offers for them. */
export function useImageCompressSettings() {
  const [format, setFormat] = useState<ImageCompressFormat>("same");
  const [quality, setQuality] = useState(80);
  const [maxResolution, setMaxResolution] = useState("original");
  const [strip, setStrip] = useState(false);
  const [keepOriginal, setKeepOriginal] = useState(true);

  const { data: resolutions = [] } = useQuery({
    queryKey: qk.compressResolutions(),
    queryFn: () => compressApi.resolutions(),
  });
  const resolution = resolutions.find((r) => r.id === maxResolution);
  const capped = resolution && resolution.id !== "original";
  const lossy = format !== "png";

  return {
    format,
    setFormat,
    quality,
    setQuality,
    lossy,
    resolutions,
    maxResolution,
    setMaxResolution,
    maxShortSide: resolution?.max_short_side ?? null,
    strip,
    setStrip,
    keepOriginal,
    setKeepOriginal,
    summary: [
      FORMAT_LABEL[format],
      lossy && `quality ${quality}`,
      capped && `max ${resolution.label}`,
      strip && "metadata stripped",
    ]
      .filter(Boolean)
      .join(" · "),
  };
}

export type ImageCompressSettingsState = ReturnType<typeof useImageCompressSettings>;
