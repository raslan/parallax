"use client";

import { useEffect, useRef } from "react";
import manifestJson from "@/lib/media-manifest.json";
import { useReducedMotion } from "./use-reduced-motion";

type Entry = { alt: string; src: string; poster?: string; width: number; height: number };
const manifest = manifestJson as unknown as Record<string, Entry>;

/** A muted looping clip that plays only while on screen, and stays on its poster when motion is reduced. */
export function ObClip({ id, className }: { id: string; className?: string }) {
  const clip = manifest[id];
  if (!clip) throw new Error(`<ObClip id="${id}" /> has no entry in lib/media-manifest.json`);
  const ref = useRef<HTMLVideoElement>(null);
  const reduced = useReducedMotion();

  useEffect(() => {
    const video = ref.current;
    if (!video || reduced) return;
    const io = new IntersectionObserver(
      ([e]) => {
        if (e?.isIntersecting) void video.play().catch(() => {});
        else video.pause();
      },
      { threshold: 0.4 },
    );
    io.observe(video);
    return () => io.disconnect();
  }, [reduced]);

  return (
    <video
      ref={ref}
      className={className}
      width={clip.width}
      height={clip.height}
      poster={clip.poster ? `/media/${clip.poster}` : undefined}
      aria-label={clip.alt}
      role="img"
      muted
      loop
      playsInline
      preload={reduced ? "none" : "auto"}
    >
      <source src={`/media/${clip.src}`} type="video/mp4" />
    </video>
  );
}
