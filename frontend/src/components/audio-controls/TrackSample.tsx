import { useCallback, useRef, useState } from "react";
import { Loader2, Pause, Play } from "lucide-react";
import { LabeledSlider } from "@/components/LabeledSlider";
import { Button } from "@/components/ui/button";
import { formatDuration } from "@/lib/format";

// One track is heard at a time, across every group.
let heard: HTMLAudioElement | null = null;

const clock = (seconds: number) => (seconds < 1 ? "0:00" : formatDuration(seconds));

function Player({ blob, label, autoPlay }: { blob: Blob; label: string; autoPlay: boolean }) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [length, setLength] = useState(0);

  // A removed element plays on until it is paused, so the ref's cleanup stops it.
  const attach = useCallback(
    (el: HTMLAudioElement) => {
      audio.current = el;
      const url = URL.createObjectURL(blob);
      el.src = url;
      // iOS refuses to play this long after the tap: the play button is there for that.
      if (autoPlay) void el.play().catch(() => {});
      return () => {
        el.pause();
        el.removeAttribute("src");
        URL.revokeObjectURL(url);
      };
    },
    [blob, autoPlay],
  );

  const Icon = playing ? Pause : Play;
  return (
    <span className="flex min-w-40 flex-1 items-center gap-2">
      <audio
        ref={attach}
        onPlay={(e) => {
          if (heard !== e.currentTarget) heard?.pause();
          heard = e.currentTarget;
          setPlaying(true);
        }}
        onPause={() => setPlaying(false)}
        onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
        onDurationChange={(e) => {
          const { duration } = e.currentTarget;
          setLength(Number.isFinite(duration) ? duration : 0);
        }}
      >
        <track kind="captions" />
      </audio>
      <Button
        size="sm"
        variant="outline"
        aria-label={`${playing ? "Pause" : "Play"} ${label}`}
        className="h-8 w-8 shrink-0 p-0 pointer-coarse:h-11 pointer-coarse:w-11"
        onClick={() => {
          const el = audio.current;
          if (!el) return;
          if (playing) el.pause();
          else void el.play().catch(() => {});
        }}
      >
        <Icon className="h-3.5 w-3.5" />
      </Button>
      <LabeledSlider
        label={`Position in the sample of ${label}`}
        valueText={clock(time)}
        value={time}
        max={length || 1}
        step={0.1}
        onChange={(seconds) => {
          if (audio.current) audio.current.currentTime = seconds;
          setTime(seconds);
        }}
        className="min-w-0 flex-1"
      />
      <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{clock(time)}</span>
    </span>
  );
}

/** Listen, then a player for the sample once it is here. A silent one stays a greyed button. */
export function TrackSample({
  label,
  sample,
  loading,
  onListen,
}: {
  label: string;
  sample: { audio: Blob; silent: boolean } | undefined;
  loading: boolean;
  onListen: () => void;
}) {
  // A sample kept from earlier is shown, not played: only a tap here starts one.
  const [asked, setAsked] = useState(false);
  if (sample && !sample.silent) {
    return <Player blob={sample.audio} label={label} autoPlay={asked} />;
  }
  const Icon = loading ? Loader2 : Play;
  return (
    <Button
      size="sm"
      variant="outline"
      aria-label={`Listen to ${label}`}
      disabled={loading || sample?.silent}
      onClick={() => {
        setAsked(true);
        onListen();
      }}
      className="h-8 text-xs pointer-coarse:h-11"
    >
      <Icon className={loading ? "mr-1.5 h-3.5 w-3.5 animate-spin" : "mr-1.5 h-3.5 w-3.5"} />
      Listen
    </Button>
  );
}
