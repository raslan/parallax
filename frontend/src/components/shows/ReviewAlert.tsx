import { ArrowRight } from "lucide-react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import type { Show } from "@/types/shows";

/** The show page's notice that held videos need a decision. Nothing when none are held. */
export function ReviewAlert({ showId, show }: { showId: number; show: Show | undefined }) {
  const count = show?.held_count ?? 0;
  if (count === 0) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-px-surface p-3 animate-fade-in">
      <p className="min-w-0 text-sm tabular-nums">
        {count === 1 ? "1 video is waiting for review." : `${count} videos are waiting for review.`}
      </p>
      <Button asChild className="max-sm:w-full pointer-coarse:h-11">
        <Link to={`/custom-shows/${showId}/review`}>
          Review
          <ArrowRight className="ml-2 h-4 w-4" />
        </Link>
      </Button>
    </div>
  );
}
