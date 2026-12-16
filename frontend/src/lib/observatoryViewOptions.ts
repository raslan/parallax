import type { LibraryKind } from "@/types/observatory";

export const KIND_OPTIONS: { id: LibraryKind; label: string }[] = [
  { id: "all", label: "All" },
  { id: "image", label: "Photos" },
  { id: "video", label: "Videos" },
];
