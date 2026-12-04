import { TapHint } from "@/components/TapHint";
import type { Candidate } from "@/types/subtitle";

const HINT = "A season pack: only this episode's file is used";

/**
 * A small tag on a candidate that is a season pack, not one episode. Nothing for any other.
 * `tappable` where nothing around it takes a tap, so a screen without hover can read the hint.
 */
export function SeasonPackTag({
  candidate,
  tappable = false,
}: {
  candidate: Pick<Candidate, "release_kind">;
  tappable?: boolean;
}) {
  if (candidate.release_kind !== "season_pack") return null;
  const tag = (
    <span
      title={HINT}
      className="touch-target shrink-0 rounded-sm border border-amber-500/50 px-1 text-3xs font-medium text-amber-500"
    >
      season pack
    </span>
  );
  return tappable ? <TapHint content={HINT}>{tag}</TapHint> : tag;
}
