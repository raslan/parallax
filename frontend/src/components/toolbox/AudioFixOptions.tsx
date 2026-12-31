import type { ComponentProps } from "react";
import { FixOptions, type Fix } from "@/components/toolbox/FixOptions";
import { TrimFields } from "@/components/toolbox/TrimFields";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { AudioChannelOp } from "@/lib/api/audioToolbox";
import {
  AUDIO_FIX_LABELS,
  AUDIO_FIX_ORDER,
  CHANNEL_OPTIONS,
  type AudioFixKey,
  type AudioFixValues,
} from "@/lib/toolboxFixes";

function Hint({ children }: { children: React.ReactNode }) {
  return <p className="text-2xs text-muted-foreground">{children}</p>;
}

function fixesOf(
  values: AudioFixValues,
  onChange: (patch: Partial<AudioFixValues>) => void,
): Fix<AudioFixKey>[] {
  const fixes: Record<
    AudioFixKey,
    Pick<Fix<AudioFixKey>, "group" | "description" | "value" | "body">
  > = {
    trim: {
      group: "Cut and time",
      description: "Cut seconds off the start and/or end.",
      value: `${values.trimStart}s start · ${values.trimEnd}s end`,
      body: (
        <>
          <Hint>Cut seconds off the start and/or end.</Hint>
          <TrimFields start={values.trimStart} end={values.trimEnd} onChange={onChange} />
        </>
      ),
    },
    channel: {
      group: "Sound",
      description: "Remap channels — fix one-ear audio or collapse to mono.",
      value: CHANNEL_OPTIONS.find((o) => o.value === values.channelOp)?.label ?? values.channelOp,
      body: (
        <>
          <Hint>Remap channels — fix one-ear audio or collapse to mono.</Hint>
          <Select
            value={values.channelOp}
            onValueChange={(v) => onChange({ channelOp: v as AudioChannelOp })}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {CHANNEL_OPTIONS.map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </>
      ),
    },
    normalize: {
      group: "Sound",
      description: "Even out loudness to EBU R128 (two-pass).",
      value: "",
      body: <Hint>Even out loudness to EBU R128 (two-pass). No settings.</Hint>,
    },
    repair: {
      group: "Sound",
      description: "For files that stop or skip partway through.",
      value: "",
      body: (
        <Hint>
          For files that stop or skip partway through. Unreadable parts of the audio are replaced
          with silence. Uncompressed audio (WAV, AIFF) and MP2 cannot be repaired and are left
          unchanged. No settings.
        </Hint>
      ),
    },
    m4a: {
      group: "File",
      description:
        "Move Opus audio from .opus or .ogg into an .m4a file, without re-encoding, so iPhone and iPad can seek in it.",
      value: "",
      body: (
        <Hint>
          Move Opus audio from .opus or .ogg into an .m4a file, without re-encoding, so iPhone and
          iPad can seek in it. Other files are left unchanged. No settings.
        </Hint>
      ),
    },
  };
  return AUDIO_FIX_ORDER.map((key) => ({ key, label: AUDIO_FIX_LABELS[key], ...fixes[key] }));
}

/** The sections of Audio Toolbox's options drawer. */
export function AudioFixOptions({
  values,
  onChange,
  ...rest
}: Omit<ComponentProps<typeof FixOptions<AudioFixKey>>, "fixes"> & {
  values: AudioFixValues;
  onChange: (patch: Partial<AudioFixValues>) => void;
}) {
  return <FixOptions fixes={fixesOf(values, onChange)} {...rest} />;
}
