import type { ComponentProps } from "react";
import { Film, SearchX } from "lucide-react";
import { EmptyState } from "@/components/EmptyState";
import { GridSkeleton } from "@/components/Skeletons";
import { ShellBody } from "@/components/browse/ShellBody";
import { VideoFileBrowser } from "@/components/files/VideoFileBrowser";
import type { VideoFile } from "@/types/file";

/** The library browser, picking: `items` null while loading, `total` the folder's file count. */
export function PickStep<S extends string>({
  items,
  total,
  browser,
  ...shell
}: Omit<ComponentProps<typeof ShellBody<VideoFile, S>>, "children" | "icon"> & {
  items: VideoFile[] | null;
  total: number;
  browser: Omit<ComponentProps<typeof VideoFileBrowser>, "items">;
}) {
  return (
    <ShellBody {...shell} icon={Film}>
      {!items ? (
        <GridSkeleton cardKind="video" />
      ) : items.length === 0 ? (
        <EmptyState
          icon={total > 0 ? SearchX : Film}
          title="No files found"
          description={total > 0 ? "No files match your filters." : "No files in this folder."}
          size="sm"
        />
      ) : (
        <VideoFileBrowser {...browser} items={items} />
      )}
    </ShellBody>
  );
}
