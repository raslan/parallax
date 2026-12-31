import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { audioCompressApi, qk } from "@/lib/api";
import { estimateAudioSize } from "@/lib/audioCompress";
import type { AudioFile } from "@/types/audio";

/**
 * The Audio Compress page's options, what the server offers for them, and what a run with them
 * would do to each file of the open library.
 */
export function useAudioCompressSettings(libraryId: number | null | undefined) {
  const [codec, setCodecOnly] = useState("opus");
  const [bitrate, setBitrate] = useState(128);
  const [keepOriginal, setKeepOriginal] = useState(true);
  const [m4a, setM4a] = useState(false);

  const { data: codecs = [] } = useQuery({
    queryKey: qk.audioCompressCodecs(),
    queryFn: () => audioCompressApi.codecs(),
  });

  // Seed codec + bitrate from the codec list once (prefers opus).
  const codecSeeded = useRef(false);
  useEffect(() => {
    if (codecs.length === 0 || codecSeeded.current) return;
    codecSeeded.current = true;
    const first = codecs.find((c) => c.id === "opus") ?? codecs[0]!;
    setCodecOnly(first.id);
    setBitrate(first.bitrate_default);
  }, [codecs]);

  // What a run at these settings would do with each file: the server applies the skip rule.
  const targetKbps = useDebouncedValue(bitrate, 300);
  const { data: aboveTarget } = useQuery({
    queryKey: qk.audioAboveTarget(libraryId ?? -1, codec, targetKbps),
    queryFn: () => audioCompressApi.aboveTarget(libraryId as number, codec, targetKbps),
    enabled: libraryId != null,
    placeholderData: keepPreviousData,
  });
  const skips = useMemo(() => new Set(aboveTarget?.skip_ids), [aboveTarget]);
  const estimate = useCallback(
    (f: AudioFile) => (skips.has(f.id) ? f.size : estimateAudioSize(f.duration, bitrate)),
    [skips, bitrate],
  );

  return {
    codecs,
    codec,
    setCodec: (id: string) => {
      setCodecOnly(id);
      setBitrate(codecs.find((c) => c.id === id)?.bitrate_default ?? bitrate);
    },
    bitrate,
    setBitrate,
    keepOriginal,
    setKeepOriginal,
    m4a,
    setM4a,
    aboveTarget,
    skips,
    estimate,
    request: (ids: number[]) => ({
      file_ids: ids,
      codec,
      bitrate,
      keep_original: keepOriginal,
      m4a: codec === "opus" && m4a,
    }),
  };
}

export type AudioCompressSettingsState = ReturnType<typeof useAudioCompressSettings>;
