import { useState } from "react";
import { Tv } from "lucide-react";
import { Link } from "react-router";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import type { Show } from "@/types/shows";

export function ShowCard({ show }: { show: Show }) {
  const [posterFailed, setPosterFailed] = useState(false);
  return (
    <Link
      to={`/custom-shows/${show.id}`}
      className="block min-w-0 rounded-lg focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Card className="min-w-0 animate-fade-in overflow-hidden bg-px-surface transition-colors hover:bg-accent/40">
        <div className="flex aspect-2/3 w-full items-center justify-center bg-primary/10 text-primary">
          {show.has_poster && !posterFailed ? (
            <img
              src={`/api/shows/${show.id}/poster?v=${encodeURIComponent(show.last_synced_at ?? "")}`}
              alt=""
              loading="lazy"
              onError={() => setPosterFailed(true)}
              className="h-full w-full object-cover"
            />
          ) : (
            <Tv className="h-10 w-10" aria-hidden />
          )}
        </div>
        <div className="min-w-0 space-y-1.5 p-3">
          <h2 className="break-words text-sm font-semibold">{show.name}</h2>
          <p className="text-xs text-muted-foreground tabular-nums">
            {show.season_count} {show.season_count === 1 ? "season" : "seasons"} ·{" "}
            {show.episode_count} {show.episode_count === 1 ? "episode" : "episodes"}
          </p>
          {(show.syncing || show.held_count > 0 || show.missing_count > 0) && (
            <div className="flex flex-wrap gap-1.5">
              {show.syncing && (
                <Badge variant="outline" className="text-2xs">
                  Syncing
                </Badge>
              )}
              {show.held_count > 0 && (
                <Badge variant="outline" className="text-2xs">
                  {show.held_count} held
                </Badge>
              )}
              {show.missing_count > 0 && (
                <Badge variant="outline" className="text-2xs">
                  {show.missing_count} missing
                </Badge>
              )}
            </div>
          )}
        </div>
      </Card>
    </Link>
  );
}
