import { FileIcon, Film, ImageIcon, Music } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { OrganizeFile } from "@/types/organize";

export const KIND_ICON: Record<OrganizeFile["kind"], LucideIcon> = {
  image: ImageIcon,
  video: Film,
  audio: Music,
  other: FileIcon,
};
