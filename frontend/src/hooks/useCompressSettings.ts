import { useEffect, useMemo, useRef, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { compressApi, qk } from "@/lib/api";
import { DEFAULT_AUDIO_PICK, type AudioPick } from "@/lib/compressAudio";
import { COPY_VIDEO, type EncodeSettings } from "@/lib/compressFile";
import type { CompressCodec } from "@/types/compress";
import type { VideoFile } from "@/types/file";

function crfRangeOf(codecs: CompressCodec[], codec: string): { min: number; max: number } {
  const c = codecs.find((x) => x.id === codec);
  return c ? { min: c.crf_min, max: c.crf_max } : { min: 0, max: 51 };
}

/**
 * The Compress page's settings, what the server offers for them, and `enc`, the same settings as
 * the size estimates read them. `files` are those in the open folder and `filesAt` when they were
 * read, for the question of which ones "combine audio tracks" applies to.
 */
export function useCompressSettings(files: VideoFile[] | undefined, filesAt: number) {
  const [codec, setCodecOnly] = useState("hevc");
  const [crf, setCrf] = useState(28);
  const [speed, setSpeed] = useState("medium");
  const [keepOriginal, setKeepOriginal] = useState(true);
  const [maxResolution, setMaxResolution] = useState("original");
  const [audio, setAudio] = useState<AudioPick>(DEFAULT_AUDIO_PICK);

  const { data: codecs = [] } = useQuery({
    queryKey: qk.compressCodecs(),
    queryFn: () => compressApi.codecs(),
  });
  const { data: resolutions = [] } = useQuery({
    queryKey: qk.compressResolutions(),
    queryFn: () => compressApi.resolutions(),
  });
  const { data: audioOptions } = useQuery({
    queryKey: qk.compressAudioOptions(),
    queryFn: () => compressApi.audioOptions(),
  });
  const { data: families } = useQuery({
    queryKey: qk.compressEncoderFamilies(),
    queryFn: () => compressApi.encoderFamilies(),
    staleTime: Infinity,
  });

  // Seed codec + CRF from the codec list once (prefers hevc). A `useQuery`
  // refetch changes the array identity — guard so it doesn't clobber the
  // user's later codec/CRF choice.
  const codecSeeded = useRef(false);
  useEffect(() => {
    if (codecs.length === 0 || codecSeeded.current) return;
    codecSeeded.current = true;
    const first = codecs.find((x) => x.id === "hevc") ?? codecs[0]!;
    setCodecOnly(first.id);
    setCrf(first.default_crf);
  }, [codecs]);

  const copying = codec === COPY_VIDEO.id;
  const maxShortSide = copying
    ? null
    : (resolutions.find((r) => r.id === maxResolution)?.max_short_side ?? null);

  const fileIds = files?.map((f) => f.id) ?? [];
  const combineQ = useQuery({
    queryKey: qk.compressCombinePreview(fileIds, filesAt),
    queryFn: () => compressApi.combinePreview(fileIds),
    enabled: audio.combine && fileIds.length > 0,
    placeholderData: keepPreviousData,
  });
  const preview = audio.combine ? combineQ.data : undefined;
  const combineIds = useMemo(() => new Set(preview?.combine_ids), [preview]);

  const enc = useMemo<EncodeSettings>(
    () => ({ codec, crf, speed, maxShortSide, audio, audioOptions, families, combineIds }),
    [codec, crf, speed, maxShortSide, audio, audioOptions, families, combineIds],
  );

  return {
    codecs: useMemo(() => [...codecs, COPY_VIDEO], [codecs]),
    codec,
    setCodec: (id: string) => {
      setCodecOnly(id);
      setCrf(codecs.find((c) => c.id === id)?.default_crf ?? 23);
    },
    crf,
    setCrf,
    crfRange: crfRangeOf(codecs, codec),
    speed,
    setSpeed,
    // The speed presets only change an NVENC or software encode; QSV and VAAPI have none.
    showSpeed: !copying && !["qsv", "vaapi"].includes(families?.[codec] ?? ""),
    keepOriginal,
    setKeepOriginal,
    resolutions,
    maxResolution,
    setMaxResolution,
    audioOptions,
    audio,
    setAudio,
    copying,
    nothingToDo: copying && audio.mode === "copy" && !audio.combine && !audio.repair,
    enc,
    combine: preview && {
      ids: combineIds,
      skipped: new Set(preview.skipped_ids),
    },
    combineError: combineQ.error,
    request: (ids: number[]) => ({
      file_ids: ids,
      codec,
      crf,
      speed,
      keep_original: keepOriginal,
      max_resolution: copying || maxResolution === "original" ? null : maxResolution,
      audio_mode: audio.mode,
      audio_quality: audio.quality,
      audio_stereo: audio.stereo,
      combine_audio: audio.combine,
      repair_audio: audio.repair,
    }),
  };
}

export type CompressSettingsState = ReturnType<typeof useCompressSettings>;
