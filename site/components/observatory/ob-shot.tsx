import manifestJson from "@/lib/media-manifest.json";

type Entry = { alt: string; src: string; width: number; height: number };
const manifest = manifestJson as unknown as Record<string, Entry>;

function entry(id: string): Entry {
  const shot = manifest[id];
  if (!shot) throw new Error(`<ObShot id="${id}" /> has no entry in lib/media-manifest.json`);
  return shot;
}

/** A still from the manifest. `phoneId` is a second still shown instead under 768px. */
export function ObShot({
  id,
  phoneId,
  className,
  priority,
}: {
  id: string;
  phoneId?: string;
  className?: string;
  priority?: boolean;
}) {
  const shot = entry(id);
  const phone = phoneId ? entry(phoneId) : null;
  return (
    <picture>
      {phone && <source media="(max-width: 767px)" srcSet={`/media/${phone.src}`} />}
      {/* eslint-disable-next-line @next/next/no-img-element -- static export, images are pre-optimised WebP */}
      <img
        className={className}
        src={`/media/${shot.src}`}
        alt={shot.alt}
        width={shot.width}
        height={shot.height}
        loading={priority ? "eager" : "lazy"}
      />
    </picture>
  );
}
