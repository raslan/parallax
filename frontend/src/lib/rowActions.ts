import { Copy, Play } from "lucide-react";
import { toast } from "sonner";
import type { RowAction } from "@/components/RowMenu";

/** Play + Copy path (when a path is known), then any page-specific actions. */
export function buildRowActions({
  onPlay,
  path,
  extra = [],
}: {
  onPlay?: () => void;
  path?: string;
  extra?: RowAction[];
}): RowAction[] {
  const actions: RowAction[] = [];
  if (onPlay) actions.push({ label: "Play", icon: Play, onSelect: onPlay });
  if (path) {
    actions.push({
      label: "Copy path",
      icon: Copy,
      onSelect: () => {
        navigator.clipboard
          .writeText(path)
          .then(() => toast.success("Path copied"))
          .catch(() => toast.error("Couldn't copy the path"));
      },
    });
  }
  return [...actions, ...extra];
}
