import manifestJson from "@/lib/media-manifest.json";
import { DEFAULT_THEME, THEMES } from "@/lib/themes.generated";

type Entry = {
  id: string;
  kind: "still" | "clip";
  alt: string;
  src: string;
  width: number;
  height: number;
  theme?: string;
  baseId?: string;
};

const manifest = manifestJson as Record<string, Entry>;

const SHOW_ONLY_CURRENT = THEMES.map(
  (t) => `html[data-theme="${t.id}"] .ob-shot picture[data-theme-for="${t.id}"]{display:block}`,
).join("");
const HIDE_OTHERS = ".ob-shot picture[data-theme-for]{display:none}";

/**
 * A screenshot captured once per theme (`themes: true` in its shot definition), shown in whichever
 * theme the visitor picked, with no script and no flash of the wrong colours. Unlike the landing's
 * ZoomImage it does not open a dialog: docs read in a narrow column, so it stays inline.
 */
export function ThemedShot({ id, className }: { id: string; className?: string }) {
  const base = manifest[id];
  if (!base) {
    throw new Error(
      `<ThemedShot id="${id}" /> has no entry in lib/media-manifest.json — run npm run capture -- --only ${id}`,
    );
  }
  return (
    <span className={`ob-shot my-6 block ${className ?? ""}`}>
      <style>{HIDE_OTHERS + SHOW_ONLY_CURRENT}</style>
      {THEMES.map((t) => {
        const shot = manifest[t.id === DEFAULT_THEME ? id : `${id}.${t.id}`];
        if (!shot) {
          throw new Error(
            `<ThemedShot id="${id}" /> has no take for the "${t.id}" theme — run npm run capture -- --only ${id}`,
          );
        }
        return (
          <picture key={t.id} data-theme-for={t.id}>
            {/* eslint-disable-next-line @next/next/no-img-element -- static export, images are pre-optimised WebP */}
            <img
              className="h-auto w-full rounded-lg border border-fd-border"
              src={`/media/${shot.src}`}
              alt={shot.alt}
              width={shot.width}
              height={shot.height}
              loading="lazy"
            />
          </picture>
        );
      })}
    </span>
  );
}
