import type { CompressSettingsState } from "@/hooks/useCompressSettings";
import { COPY_VIDEO, exceedsMaxResolution, totalsOf } from "@/lib/compressFile";
import type { VideoFile } from "@/types/file";

/** Compress's quick selections among `files`, each with its count, size and estimate. */
export function compressSmartSets(
  files: VideoFile[],
  settings: Pick<CompressSettingsState, "codecs" | "resolutions" | "maxResolution" | "enc">,
) {
  const { codecs, resolutions, maxResolution, enc } = settings;
  const { codec, maxShortSide } = enc;
  const set = (id: string, label: string, hint: string, pick: (f: VideoFile) => boolean) => {
    const picked = files.filter(pick);
    const totals = totalsOf(picked, enc);
    return {
      id,
      label,
      hint,
      ids: picked.map((f) => f.id),
      count: totals.count,
      bytes: totals.size,
      estBytes: totals.estimated,
    };
  };
  const codecLabel = codecs.find((c) => c.id === codec)?.label ?? codec.toUpperCase();
  const capLabel = resolutions.find((r) => r.id === maxResolution)?.label ?? maxResolution;
  return [
    ...(codec === COPY_VIDEO.id
      ? []
      : [
          set(
            "codec",
            `not ${codecLabel}`,
            `Files not already encoded as ${codecLabel}`,
            (f) => f.codec_name?.toLowerCase() !== codec,
          ),
        ]),
    ...(maxShortSide != null
      ? [
          set("res", `above ${capLabel}`, `Files larger than ${capLabel}`, (f) =>
            exceedsMaxResolution(f, maxShortSide),
          ),
        ]
      : []),
    set("big", "over 1 GB", "Files larger than 1 GB", (f) => f.size > 1024 ** 3),
  ];
}
