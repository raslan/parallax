import { useLocation } from "react-router";
import {
  Palette,
  KeyRound,
  Cpu,
  Clapperboard,
  Download,
  FolderTree,
  Heart,
  Captions,
  Zap,
  Wrench,
} from "lucide-react";

export const SETTINGS_SECTIONS = [
  { id: "general", label: "General", icon: Palette },
  { id: "libraries", label: "Libraries", icon: FolderTree },
  { id: "transcoder", label: "Transcoder", icon: Clapperboard },
  { id: "subtitles", label: "Subtitles", icon: Captions },
  { id: "credentials", label: "Keys & Accounts", icon: KeyRound },
  { id: "ai", label: "AI Models", icon: Cpu },
  { id: "hardware", label: "Hardware", icon: Zap },
  { id: "downloads", label: "Downloads", icon: Download },
  { id: "maintenance", label: "Maintenance", icon: Wrench },
  { id: "credits", label: "Credits", icon: Heart },
] as const;

export const ACCOUNT_HASH = "#account";

/** The section the address names: General for none, an unknown one, or the Account card link. */
export function useSettingsSection() {
  const { search, hash } = useLocation();
  const id = hash === ACCOUNT_HASH ? null : new URLSearchParams(search).get("tab");
  return SETTINGS_SECTIONS.find((s) => s.id === id) ?? SETTINGS_SECTIONS[0];
}
