import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { qk, upscaleApi } from "@/lib/api";
import type { UpscaleResizeMode, UpscaleScale, UpscaleTierId } from "@/types/upscale";

/** The Upscale page's options and the models the server offers for them. */
export function useUpscaleSettings() {
  const [tier, setTier] = useState<UpscaleTierId>("fast");
  const [scale, setScale] = useState<UpscaleScale>(4);
  const [resizeMode, setResizeMode] = useState<UpscaleResizeMode>("size");
  const [prescale, setPrescale] = useState(50);
  const [forceCpu, setForceCpu] = useState(false);
  const [originals, setOriginals] = useState<"keep" | "replace" | "overwrite">("keep");

  const { data: tierData } = useQuery({
    queryKey: qk.upscaleTiers(),
    queryFn: () => upscaleApi.tiers(),
    staleTime: Infinity,
  });
  const tiers = tierData?.tiers ?? [];
  const current = tiers.find((t) => t.id === tier);
  // Pre-scaling always runs the model at its own native scale; output size picks the scale.
  const native = (current?.scale ?? 2) as UpscaleScale;
  const prescaling = resizeMode === "prescale";
  const replace = originals !== "keep";
  const keepOriginal = originals !== "overwrite";
  const effScale = prescaling ? native : scale;
  const effPrescale = prescaling ? prescale : 100;

  return {
    tiers,
    tier,
    current,
    gpuAvailable: tierData?.gpu_available ?? false,
    // Each model has its own natural size: moving to a model with a different native scale starts
    // from that, while a model with the same native scale keeps whatever size was chosen.
    pickTier: (id: UpscaleTierId) => {
      setTier(id);
      const next = tiers.find((t) => t.id === id);
      if (next && current && next.scale !== current.scale) setScale(next.scale as UpscaleScale);
    },
    scale,
    setScale,
    resizeMode,
    setResizeMode,
    prescaling,
    native,
    prescale,
    setPrescale,
    forceCpu,
    setForceCpu,
    originals,
    setOriginals,
    replace,
    keepOriginal,
    effScale,
    effPrescale,
    sizeLabel: prescaling ? `${prescale}% then ${native}×` : `${scale}×`,
    request: (ids: number[]) => ({
      file_ids: ids,
      tier,
      scale: effScale,
      prescale: effPrescale,
      replace,
      keep_original: keepOriginal,
      force_cpu: forceCpu,
    }),
  };
}

export type UpscaleSettingsState = ReturnType<typeof useUpscaleSettings>;
