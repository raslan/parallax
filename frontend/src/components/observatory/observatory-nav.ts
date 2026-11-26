import { Disc3, Library, type LucideIcon } from "lucide-react";

export type ObservatoryTabId = "library" | "audio";

export const OBSERVATORY_TABS: {
  id: ObservatoryTabId;
  label: string;
  to: string;
  icon: LucideIcon;
}[] = [
  { id: "library", label: "Library", to: "/observatory", icon: Library },
  { id: "audio", label: "Audio", to: "/observatory/audio", icon: Disc3 },
];

/** Library owns /observatory and everything under it except the Audio page. */
export function observatoryTab(pathname: string): ObservatoryTabId {
  return pathname === "/observatory/audio" || pathname.startsWith("/observatory/audio/")
    ? "audio"
    : "library";
}
