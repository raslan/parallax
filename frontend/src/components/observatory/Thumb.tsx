import { useState } from "react";

/**
 * A thumbnail over its parent's tint. A failed load (the server answered an error) renders
 * nothing, so the tint stays as the placeholder. `aspect` (width over height) gives the image
 * intrinsic dimensions so a late load never shifts the layout.
 */
export function Thumb({
  src,
  aspect = 1,
  lazy = true,
  className = "size-full object-cover",
}: {
  src: string;
  aspect?: number;
  lazy?: boolean;
  className?: string;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  if (failed === src) return null;
  return (
    <img
      src={src}
      alt=""
      width={Math.max(1, Math.round(aspect * 240))}
      height={240}
      loading={lazy ? "lazy" : undefined}
      decoding="async"
      onError={() => setFailed(src)}
      className={className}
    />
  );
}
