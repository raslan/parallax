import { useState } from "react";
import { api, imageApi } from "@/lib/api";
import { cn } from "@/lib/utils";
import type { CatalogueRow } from "@/types/catalogue";

/** A folder card's picture, behind its text. Nothing at all until it loads, or if it cannot. */
export function FolderCover({ row }: { row: CatalogueRow }) {
  const [state, setState] = useState<"loading" | "shown" | "failed">("loading");
  if (state === "failed") return null;
  const url = row.kind === "image" ? imageApi.thumbnailUrl : api.thumbnailUrl;
  return (
    <span
      aria-hidden
      className={cn(
        "absolute inset-0 -z-10 overflow-hidden rounded-[inherit] transition-opacity duration-200",
        state === "loading" && "opacity-0",
      )}
    >
      <img
        src={url(row.id, row.mtime)}
        alt=""
        loading="lazy"
        draggable={false}
        onLoad={() => setState("shown")}
        onError={() => setState("failed")}
        className="h-full w-full object-cover transition-transform duration-200 ease-out group-hover:scale-105"
      />
      <span className="absolute inset-0 bg-linear-to-r from-px-elevated via-px-elevated/85 to-px-elevated/30" />
      <span className="absolute inset-0 bg-linear-to-t from-px-elevated/95 via-px-elevated/50 via-35% to-transparent to-60%" />
    </span>
  );
}
