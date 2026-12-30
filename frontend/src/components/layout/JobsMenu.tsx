import { useState } from "react";
import { useNavigate } from "react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAutoAnimate } from "@formkit/auto-animate/react";
import { Square, X } from "lucide-react";
import { Popover, PopoverTrigger, PopoverContent } from "@/components/ui/popover";
import { JobRadialIcon } from "./JobRadialIcon";
import { useJobsFeed } from "@/hooks/useJobsFeed";
import { api, qk } from "@/lib/api";
import type { Job } from "@/types/job";
import { RelativeTime } from "@/components/RelativeTime";
import { jobLabel } from "@/lib/jobs";
import { jobWords } from "@/lib/jobWords";
import { StatusDot } from "@/components/StatusDot";
import { cn } from "@/lib/utils";

const label = jobLabel;
const isActive = (s: string) => s === "running" || s === "pending";

const DOT: Record<string, "running" | "idle" | "done" | "error"> = {
  running: "running",
  pending: "idle",
  completed: "done",
  cancelled: "idle",
  failed: "error",
};

/** @public */
export function JobsMenu() {
  const [open, setOpen] = useState(false);
  const [listRef] = useAutoAnimate<HTMLDivElement>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { activeCount, aggregateProgress } = useJobsFeed();

  const { data: jobs = [] } = useQuery<Job[]>({
    queryKey: qk.jobs(),
    queryFn: () => api.getJobs(),
  });
  const active = jobs.filter((j) => isActive(j.status));
  const words = jobWords(active);
  const recent = jobs.filter((j) => !isActive(j.status)).slice(0, 8);

  const openJob = (id: number) => {
    setOpen(false);
    void navigate(`/jobs?focus=${id}`);
  };

  const viewAll = () => {
    setOpen(false);
    void navigate("/jobs");
  };

  const cancel = async (id: number) => {
    try {
      await api.cancelJob(id);
      void queryClient.invalidateQueries({ queryKey: qk.jobs() });
    } catch {
      /* surfaced on the jobs page */
    }
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        aria-label={`Jobs${activeCount ? ` (${activeCount} active)` : ""}${words ? `: ${words.long}` : ""}`}
        className="inline-flex min-h-11 min-w-11 items-center justify-center gap-2.5 rounded-md px-2 text-muted-foreground transition-colors hover:text-foreground"
      >
        <JobRadialIcon progress={aggregateProgress} count={activeCount} />
        {words && (
          <span aria-hidden className="animate-fade-in whitespace-nowrap text-xs tabular-nums">
            <span className="lg:hidden">{words.short}</span>
            <span className="max-lg:hidden">{words.long}</span>
          </span>
        )}
      </PopoverTrigger>
      {/* The padding keeps it a rem off the screen edge on a phone, where it is nearly as wide. */}
      <PopoverContent collisionPadding={16} className="w-[min(20rem,calc(100vw-2rem))]">
        <div className="flex items-center justify-between border-b px-3 py-2">
          <span className="text-sm font-semibold">Jobs</span>
        </div>
        <div ref={listRef} className="max-h-[70vh] overflow-y-auto p-1">
          {jobs.length === 0 && (
            <p className="px-3 py-6 text-center text-xs text-muted-foreground">No jobs yet.</p>
          )}

          {active.length > 0 && (
            <p className="px-2 pb-1 pt-2 text-3xs font-semibold uppercase tracking-widest text-muted-foreground">
              Active
            </p>
          )}
          {active.map((j) => (
            <div
              key={j.id}
              className="flex items-center rounded-md pr-2 hover:bg-[hsl(var(--sidebar-accent))]"
            >
              <button
                type="button"
                onClick={() => openJob(j.id)}
                className="flex min-w-0 flex-1 items-center gap-2.5 rounded-md px-2 py-2 text-left pointer-coarse:min-h-11"
              >
                <StatusDot status={DOT[j.status] ?? "running"} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-medium">{label(j.type)}</span>
                  <span className="block text-2xs text-muted-foreground">
                    {j.total_files > 0
                      ? `${j.processed_files} / ${j.total_files} · ${Math.round(j.progress)}%`
                      : `${Math.round(j.progress)}%`}
                  </span>
                </span>
              </button>
              <button
                type="button"
                title={j.status === "pending" ? "Remove this job" : "Stop this job"}
                aria-label={j.status === "pending" ? "Remove this job" : "Stop this job"}
                onClick={() => void cancel(j.id)}
                className="touch-target shrink-0 rounded p-1 text-muted-foreground hover:text-destructive"
              >
                {j.status === "pending" ? (
                  <X className="h-3.5 w-3.5" />
                ) : (
                  <Square className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
          ))}

          {recent.length > 0 && (
            <p className="px-2 pb-1 pt-3 text-3xs font-semibold uppercase tracking-widest text-muted-foreground">
              Recent
            </p>
          )}
          {recent.map((j) => (
            <button
              key={j.id}
              onClick={() => openJob(j.id)}
              className={cn(
                "flex w-full items-center gap-2.5 rounded-md px-2 py-2 text-left hover:bg-[hsl(var(--sidebar-accent))] pointer-coarse:min-h-11",
                j.status === "failed" && "text-destructive",
              )}
            >
              <StatusDot status={DOT[j.status] ?? "error"} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs font-medium">{label(j.type)}</span>
                <span className="block text-2xs text-muted-foreground">
                  {j.status} · <RelativeTime iso={j.created_at} inControl />
                </span>
              </span>
            </button>
          ))}
        </div>
        <button
          onClick={viewAll}
          className="block w-full border-t px-3 py-2 text-center text-xs text-primary hover:underline pointer-coarse:min-h-11"
        >
          View all jobs →
        </button>
      </PopoverContent>
    </Popover>
  );
}
