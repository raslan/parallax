import { useState } from "react";
import { ImageOff } from "lucide-react";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

export function VideoThumbnail({
  fileId,
  scannedAt,
  alt,
  imgClassName,
  iconClassName = "h-8 w-8 text-muted-foreground/40",
  fallbackClassName,
}: {
  fileId: number;
  scannedAt?: string | null;
  alt: string;
  imgClassName?: string;
  iconClassName?: string;
  fallbackClassName?: string;
}) {
  const [loaded, setLoaded] = useState(false);
  const [errored, setErrored] = useState(false);

  return (
    <>
      {!errored && (
        <img
          src={api.thumbnailUrl(fileId, scannedAt ?? undefined)}
          alt={alt}
          className={cn("absolute inset-0", imgClassName, loaded ? "opacity-100" : "opacity-0")}
          onLoad={() => setLoaded(true)}
          onError={() => setErrored(true)}
          loading="lazy"
        />
      )}
      {(!loaded || errored) && (
        <div className={cn("absolute inset-0 flex items-center justify-center", fallbackClassName)}>
          <ImageOff className={iconClassName} />
        </div>
      )}
    </>
  );
}
