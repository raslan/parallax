import { Disc3, FolderOpen, Library, type LucideIcon } from "lucide-react";
import { observatoryHref } from "@/lib/observatoryRoutes";

export type ObservatoryTabId = "library" | "folders" | "audio";

const TABS: { id: ObservatoryTabId; label: string; icon: LucideIcon }[] = [
  { id: "library", label: "Library", icon: Library },
  { id: "folders", label: "Folders", icon: FolderOpen },
  { id: "audio", label: "Audio", icon: Disc3 },
];

const AUDIO_PATH = "/observatory/audio";
const FOLDERS_PATH = "/observatory/folders";

/** The section tabs, each linking to its page in the given library (null only before one is known). */
export function observatoryTabs(rootId: number | null) {
  return TABS.map((t) => ({ ...t, to: observatoryHref(rootId, t.id) }));
}

/** The page a route belongs to: its own tab and everything under it, else the Library landing. */
export function observatoryTab(pathname: string): ObservatoryTabId {
  if (pathname === AUDIO_PATH || pathname.startsWith(`${AUDIO_PATH}/`)) return "audio";
  if (pathname === FOLDERS_PATH || pathname.startsWith(`${FOLDERS_PATH}/`)) return "folders";
  return "library";
}
