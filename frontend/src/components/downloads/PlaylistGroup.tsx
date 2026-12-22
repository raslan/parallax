import { useState } from "react";
import { ChevronDown, ChevronUp, Folder } from "lucide-react";
import type { DownloadItem } from "@/types/download";
import { VirtualizedGrid } from "@/components/VirtualizedGrid";
import { useIsDesktop } from "@/hooks/useIsDesktop";
import { useScrollParent } from "@/hooks/useScrollParent";
import { DownloadCard } from "./DownloadCard";

export function PlaylistGroup({
  title,
  items,
  onPlay,
  onClear,
  onDeleteFile,
  onRetry,
}: {
  title: string;
  items: DownloadItem[];
  onPlay: (item: DownloadItem) => void;
  onClear: (id: number) => void;
  onDeleteFile: (id: number) => void | Promise<void>;
  onRetry: (id: number) => void;
}) {
  const [collapsed, setCollapsed] = useState(false);
  // On a phone the group scrolls with the page: a capped box inside it would trap the finger.
  const isDesktop = useIsDesktop();
  const [scroller, groupRef] = useScrollParent();

  const total = items.length;
  const done = items.filter((i) => i.status === "completed").length;
  const failed = items.filter((i) => i.status === "failed").length;
  const active = items.filter((i) => i.status === "pending" || i.status === "running").length;

  const overallPct =
    total > 0
      ? Math.round(
          items.reduce((sum, i) => sum + (i.status === "completed" ? 100 : i.progress), 0) / total,
        )
      : 0;

  return (
    <div ref={groupRef} className="border-b border-border/40 last:border-0">
      <button
        onClick={() => setCollapsed((c) => !c)}
        className="w-full flex items-center gap-3 px-4 py-2.5 hover:bg-muted/20 transition-colors text-left group pointer-coarse:min-h-11"
      >
        <Folder className="h-3.5 w-3.5 text-primary/70 shrink-0" />
        <span className="min-w-0 flex-1 text-sm font-medium text-foreground/90 wrap-anywhere md:truncate">
          {title}
        </span>
        <div className="flex items-center gap-2 shrink-0">
          {active > 0 && (
            <span className="text-3xs text-primary font-mono tabular-nums">{overallPct}%</span>
          )}
          <span className="text-3xs text-muted-foreground font-mono tabular-nums">
            {done}/{total}
            {failed > 0 && <span className="text-red-400 ml-1">({failed} failed)</span>}
          </span>
          {collapsed ? (
            <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
          ) : (
            <ChevronUp className="h-3.5 w-3.5 text-muted-foreground" />
          )}
        </div>
      </button>

      {!collapsed && (
        <div className="pl-4 border-l border-border/30 ml-4 max-sm:pl-0">
          <VirtualizedGrid
            items={items}
            getKey={(item) => item.id}
            mode="list"
            itemHeight={92}
            dynamicHeight
            maxHeight="50vh"
            scrollElement={isDesktop ? undefined : scroller}
            renderItem={(item) => (
              <DownloadCard
                item={item}
                onPlay={onPlay}
                onClear={onClear}
                onDeleteFile={onDeleteFile}
                onRetry={onRetry}
              />
            )}
          />
        </div>
      )}
    </div>
  );
}
