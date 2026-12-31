import type { CompressSettingsState } from "@/hooks/useCompressSettings";
import type { VideoFile } from "@/types/file";

/** The picked files that have the chosen codec already, and a link that unselects them. */
export function CompressHint({
  settings,
  selectedFiles,
  onLeaveOut,
}: {
  settings: CompressSettingsState;
  selectedFiles: VideoFile[];
  onLeaveOut: (ids: ReadonlySet<number>) => void;
}) {
  const { codec, codecs, copying } = settings;
  const already = copying ? [] : selectedFiles.filter((f) => f.codec_name?.toLowerCase() === codec);
  if (already.length === 0 || already.length === selectedFiles.length) return null;
  const one = already.length === 1;
  const label = codecs.find((c) => c.id === codec)?.label ?? codec.toUpperCase();
  return (
    <>
      {already.length.toLocaleString()} {one ? "is" : "are"} already {label}.{" "}
      <button
        type="button"
        onClick={() => onLeaveOut(new Set(already.map((f) => f.id)))}
        className="touch-target font-medium text-primary underline decoration-primary/40 underline-offset-4 hover:decoration-current focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
      >
        Leave {one ? "it" : "them"} out
      </button>
    </>
  );
}
