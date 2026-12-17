import { RelativeTime } from "@/components/RelativeTime";
import { Card } from "@/components/ui/card";
import type { Show } from "@/types/shows";

function Stat({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <Card className="min-w-0 bg-px-surface p-3">
      <p className="text-2xs font-medium uppercase tracking-widest text-muted-foreground">
        {label}
      </p>
      <p className="mt-1 truncate text-lg font-semibold tabular-nums">{children}</p>
    </Card>
  );
}

export function StatStrip({ show }: { show: Show }) {
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
      <Stat label="Episodes">{show.episode_count}</Stat>
      <Stat label="Seasons">{show.season_count}</Stat>
      <Stat label="Held">{show.held_count}</Stat>
      <Stat label="Last sync">
        <RelativeTime iso={show.last_synced_at} className="text-base" />
      </Stat>
    </div>
  );
}
