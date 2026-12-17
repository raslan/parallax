import { Tv } from "lucide-react";
import { Link } from "react-router";
import { Card } from "@/components/ui/card";
import type { Show } from "@/types/shows";

export function ShowCard({ show }: { show: Show }) {
  return (
    <Link
      to={`/custom-shows/${show.id}`}
      className="block min-w-0 rounded-lg focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Card className="flex min-w-0 animate-fade-in items-center gap-3 bg-px-surface p-4 transition-colors hover:bg-accent/40">
        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
          <Tv className="h-5 w-5" aria-hidden />
        </div>
        <div className="min-w-0">
          <h2 className="truncate text-sm font-semibold">{show.name}</h2>
          <p className="truncate font-mono text-xs text-muted-foreground">{show.folder}</p>
        </div>
      </Card>
    </Link>
  );
}
