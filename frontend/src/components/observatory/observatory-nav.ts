import { Disc3, Library, type LucideIcon } from "lucide-react";
import { observatoryHref } from "@/lib/observatoryRoutes";

export type ObservatoryTabId = "library" | "audio";

const TABS: { id: ObservatoryTabId; label: string; icon: LucideIcon }[] = [
  { id: "library", label: "Library", icon: Library },
  { id: "audio", label: "Audio", icon: Disc3 },
];

/** The section tabs, each linking to its page in the given library (null only before one is known). */
export function observatoryTabs(rootId: number | null) {
  return TABS.map((t) => ({ ...t, to: observatoryHref(rootId, t.id) }));
}

/** Library owns /observatory and everything under it except the Audio page. */
export function observatoryTab(pathname: string): ObservatoryTabId {
  return pathname === "/observatory/audio" || pathname.startsWith("/observatory/audio/")
    ? "audio"
    : "library";
}
