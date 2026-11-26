import manifestJson from "@/lib/media-manifest.json";
import { DEFAULT_THEME, THEMES } from "@/lib/themes.generated";
import { themedId } from "@/lib/theme-assets";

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
  const given = manifest[id];
  if (!given) {
    throw new Error(
      `<ThemedShot id="${id}" /> has no entry in lib/media-manifest.json — run npm run capture -- --only ${id}`,
    );
  }
  // Accept a base id or any one of its theme takes: the manifest's `baseId` names the base.
  const baseId = given.baseId ?? id;
  if (given.kind === "clip") {
    if (process.env.NODE_ENV !== "production") {
      throw new Error(
        `<ThemedShot id="${id}" /> is a clip; it only renders themed stills. Use <Shot> for clips.`,
      );
    }
    return null;
  }
  return (
    <span className={`ob-shot my-6 block ${className ?? ""}`}>
      <style>{HIDE_OTHERS + SHOW_ONLY_CURRENT}</style>
      {THEMES.map((t) => {
        const shot = manifest[themedId(baseId, t.id)];
        if (!shot) {
          throw new Error(
            `<ThemedShot id="${id}" /> has no take for the "${t.id}" theme — run npm run capture -- --only ${baseId}`,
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
