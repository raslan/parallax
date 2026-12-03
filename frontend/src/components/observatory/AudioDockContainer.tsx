import { useRef, useState, type ComponentProps } from "react";
import { useAudioPeaks } from "@/hooks/observatory/useAudioPeaks";
import { useAudioPlayer } from "@/hooks/observatory/useAudioPlayer";
import { useAudioPosition } from "@/hooks/observatory/useAudioPosition";
import { canSetVolume } from "@/lib/audio/platform";
import { REPEAT_MODES, SPEEDS } from "@/lib/audio/prefs";
import type { PlayerView } from "@/types/audioPlayer";
import { AudioDock } from "./AudioDock";
import { FullScreenPlayer } from "./FullScreenPlayer";

/**
 * The dock and full-screen player over the shared player. The dock sits in the shell's slot (empty
 * until a file is queued); the full-screen player is the slot's sibling, because a slot that is
 * fixed is its own stacking layer and would hold the player under the phone's bottom bar.
 */
export function AudioDockContainer(slot: ComponentProps<"div">) {
  const p = useAudioPlayer();
  const { position, duration } = useAudioPosition();
  const peaks = useAudioPeaks(p.current?.relPath ?? null, p.queueRootId);
  const [from, setFrom] = useState<{ rect: DOMRect | null } | null>(null);
  const expandRef = useRef<HTMLButtonElement>(null);
  const [volumeSettable] = useState(canSetVolume);

  if (p.current === null) return <div {...slot} />;

  const view: PlayerView = {
    entry: p.current,
    peaks,
    playing: p.playing,
    position,
    duration: duration || p.current.duration || 0,
    subscribe: p.subscribe,
    speed: p.speed,
    boost: p.boost,
    repeat: p.repeat,
    volume: p.volume,
    volumeSettable,
    failed: p.failed,
    onToggle: p.toggle,
    onPrev: p.prev,
    onNext: p.next,
    onSkip: p.skip,
    onSeekFraction: (f) => {
      const d = duration || p.current?.duration || 0;
      if (d > 0) p.seek(f * d);
    },
    onScrubStart: p.beginScrub,
    onScrubEnd: p.endScrub,
    onCycleSpeed: () => {
      const i = SPEEDS.findIndex((s) => s === p.speed);
      p.setSpeed(SPEEDS[(i + 1) % SPEEDS.length] ?? 1);
    },
    onCycleRepeat: () => {
      const i = REPEAT_MODES.findIndex((m) => m === p.repeat);
      p.setRepeat(REPEAT_MODES[(i + 1) % REPEAT_MODES.length] ?? "off");
    },
    onVolume: p.setVolume,
    onBoost: p.setBoost,
  };

  return (
    <>
      <div {...slot}>
        <AudioDock
          view={view}
          expandRef={expandRef}
          onExpand={(rect) => {
            setFrom({ rect });
          }}
        />
      </div>
      {from && (
        <FullScreenPlayer
          view={view}
          fromRect={from.rect}
          expandRef={expandRef}
          onClose={() => {
            setFrom(null);
          }}
        />
      )}
    </>
  );
}
