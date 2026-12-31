import type { ComponentProps } from "react";
import { RefreshCw, RotateCcw, RotateCw } from "lucide-react";
import { FixOptions, type Fix } from "@/components/toolbox/FixOptions";
import { TrimFields } from "@/components/toolbox/TrimFields";
import {
  VIDEO_FIX_LABELS,
  VIDEO_FIX_ORDER,
  type VideoFixKey,
  type VideoFixValues,
} from "@/lib/toolboxFixes";
import { cn } from "@/lib/utils";

const choiceBtn = (active: boolean) =>
  cn(
    "h-9 px-3 rounded-md border text-sm capitalize transition-colors flex items-center gap-1.5 pointer-coarse:h-11",
    active
      ? "border-primary/60 bg-primary/10 text-foreground"
      : "border-border bg-background text-muted-foreground hover:border-border/80 hover:text-foreground",
  );

function Hint({ children }: { children: React.ReactNode }) {
  return <p className="text-2xs text-muted-foreground">{children}</p>;
}

function fixesOf(
  values: VideoFixValues,
  onChange: (patch: Partial<VideoFixValues>) => void,
): Fix<VideoFixKey>[] {
  const fixes: Record<
    VideoFixKey,
    Pick<Fix<VideoFixKey>, "group" | "description" | "value" | "body">
  > = {
    trim: {
      group: "Cut and time",
      description: "Cut seconds off the start and/or end.",
      value: `${values.trimStart}s start · ${values.trimEnd}s end`,
      body: (
        <>
          <Hint>
            Cut seconds off the start and/or end. Stream-copied — instant. A cut far from a keyframe
            re-encodes, and 10-bit video then becomes HEVC.
          </Hint>
          <TrimFields start={values.trimStart} end={values.trimEnd} onChange={onChange} />
        </>
      ),
    },
    audio: {
      group: "Sound",
      description: "Fix one-ear audio by copying one channel to both.",
      value: values.audioChannel,
      body: (
        <>
          <Hint>Fix one-ear audio by copying one channel to both.</Hint>
          <div className="flex flex-wrap gap-2">
            {(["auto", "left", "right"] as const).map((opt) => (
              <button
                key={opt}
                type="button"
                onClick={() => onChange({ audioChannel: opt })}
                className={choiceBtn(values.audioChannel === opt)}
              >
                {opt}
              </button>
            ))}
          </div>
        </>
      ),
    },
    rotate: {
      group: "Picture",
      description: "Actually rotates pixels — forces a re-encode (near-lossless CRF 18).",
      value: `${values.rotateDeg}°`,
      body: (
        <>
          <Hint>
            Actually rotates pixels — forces a re-encode (near-lossless CRF 18). 10-bit video
            becomes HEVC.
          </Hint>
          <div className="flex flex-wrap gap-2">
            {(
              [
                [90, RotateCw, "90° CW"],
                [270, RotateCcw, "90° CCW"],
                [180, RefreshCw, "180°"],
              ] as const
            ).map(([deg, Icon, label]) => (
              <button
                key={deg}
                type="button"
                onClick={() => onChange({ rotateDeg: deg })}
                className={choiceBtn(values.rotateDeg === deg)}
              >
                <Icon className="h-3.5 w-3.5" /> {label}
              </button>
            ))}
          </div>
        </>
      ),
    },
    normalize: {
      group: "Sound",
      description: "Even out loudness (EBU R128, single-pass).",
      value: "",
      body: <Hint>Even out loudness (EBU R128, single-pass). No settings.</Hint>,
    },
    repair: {
      group: "Sound",
      description: "For files that stop or skip partway through.",
      value: "",
      body: (
        <Hint>
          For files that stop or skip partway through. Unreadable parts of the audio are replaced
          with silence. No settings.
        </Hint>
      ),
    },
    faststart: {
      group: "File",
      description: "Move moov atom to front — fixes slow-to-seek mp4/m4v/mov.",
      value: "",
      body: <Hint>Move moov atom to front — fixes slow-to-seek mp4/m4v/mov. No settings.</Hint>,
    },
    sync: {
      group: "Sound",
      description: "Shift audio relative to video.",
      value: `${values.syncOffsetMs}ms`,
      body: (
        <>
          <Hint>Shift audio relative to video. Positive delays audio, negative advances it.</Hint>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="number"
              step={10}
              value={values.syncOffsetMs}
              onChange={(e) => onChange({ syncOffsetMs: Number(e.target.value) })}
              className="h-9 w-28 rounded-md border border-input bg-background px-2 text-sm focus:outline-hidden focus:ring-2 focus:ring-ring"
            />
            ms
          </label>
        </>
      ),
    },
  };
  return VIDEO_FIX_ORDER.map((key) => ({ key, label: VIDEO_FIX_LABELS[key], ...fixes[key] }));
}

/** The sections of Toolbox's options drawer. */
export function VideoFixOptions({
  values,
  onChange,
  ...rest
}: Omit<ComponentProps<typeof FixOptions<VideoFixKey>>, "fixes"> & {
  values: VideoFixValues;
  onChange: (patch: Partial<VideoFixValues>) => void;
}) {
  return <FixOptions fixes={fixesOf(values, onChange)} {...rest} />;
}
