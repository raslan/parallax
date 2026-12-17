import manifestJson from "@/lib/media-manifest.json";

type Entry = { alt: string; src: string; width: number; height: number };
const manifest = manifestJson as unknown as Record<string, Entry>;

export function ObShot({
  id,
  className,
  priority,
}: {
  id: string;
  className?: string;
  priority?: boolean;
}) {
  const shot = manifest[id];
  if (!shot) throw new Error(`<ObShot id="${id}" /> has no entry in lib/media-manifest.json`);
  // eslint-disable-next-line @next/next/no-img-element -- static export, images are pre-optimised WebP
  return (
    <img
      className={className}
      src={`/media/${shot.src}`}
      alt={shot.alt}
      width={shot.width}
      height={shot.height}
      loading={priority ? "eager" : "lazy"}
    />
  );
}
