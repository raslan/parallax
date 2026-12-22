import { useLocation } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { api, imageApi, audioLibrariesApi, qk } from "@/lib/api";
import {
  Film,
  Copy,
  Minimize2,
  Wrench,
  Archive,
  Images,
  Wand2,
  Captions,
  Combine,
  Download,
  FolderTree,
  Maximize2,
  AudioLines,
  GalleryThumbnails,
  Tv,
  type LucideIcon,
} from "lucide-react";

/** @public */
export type NavItem = {
  to: string;
  icon: LucideIcon;
  label: string;
  group?: "General" | "Download";
};
export type SectionId = "videos" | "images" | "tools" | "audio";
export type Section = { id: SectionId; label: string; icon: LucideIcon; items: NavItem[] };

export const SECTIONS: Section[] = [
  {
    id: "videos",
    label: "Videos",
    icon: Film,
    items: [
      { to: "/files", icon: Film, label: "Files" },
      { to: "/duplicates", icon: Copy, label: "Duplicates" },
      { to: "/compress", icon: Minimize2, label: "Compress" },
      { to: "/toolbox", icon: Wrench, label: "Toolbox" },
      { to: "/splice", icon: Combine, label: "Splice" },
      { to: "/originals", icon: Archive, label: "Originals" },
    ],
  },
  {
    id: "images",
    label: "Images",
    icon: Images,
    items: [
      { to: "/images", icon: Images, label: "Images" },
      { to: "/image-duplicates", icon: Copy, label: "Duplicates" },
      { to: "/image-compress", icon: Minimize2, label: "Compress" },
      { to: "/image-upscale", icon: Maximize2, label: "Upscale" },
      { to: "/image-originals", icon: Archive, label: "Originals" },
    ],
  },
  {
    id: "audio",
    label: "Audio",
    icon: AudioLines,
    items: [
      { to: "/audio-files", icon: Film, label: "Files" },
      { to: "/audio-duplicates", icon: Copy, label: "Duplicates" },
      { to: "/audio-compress", icon: Minimize2, label: "Compress" },
      { to: "/audio-toolbox", icon: Wrench, label: "Toolbox" },
      { to: "/audio-originals", icon: Archive, label: "Originals" },
    ],
  },
  {
    id: "tools",
    label: "Tools",
    icon: Wrench,
    items: [
      { to: "/organize", icon: FolderTree, label: "Organize", group: "General" },
      { to: "/identify", icon: Wand2, label: "Identify", group: "General" },
      { to: "/subtitles", icon: Captions, label: "Subtitles", group: "General" },
      { to: "/audio-controls", icon: AudioLines, label: "Audio Controls", group: "General" },
      { to: "/downloads", icon: Download, label: "Downloads", group: "Download" },
      { to: "/galleries", icon: GalleryThumbnails, label: "Galleries", group: "Download" },
      { to: "/custom-shows", icon: Tv, label: "Custom Shows", group: "Download" },
    ],
  },
];

/** Items split into runs of the same group, in order; a section without groups is one run. */
export function groupedItems(
  items: NavItem[],
): { group: NavItem["group"] | null; items: NavItem[] }[] {
  const runs: { group: NavItem["group"] | null; items: NavItem[] }[] = [];
  for (const item of items) {
    const group = item.group ?? null;
    const last = runs[runs.length - 1];
    if (last && last.group === group) last.items.push(item);
    else runs.push({ group, items: [item] });
  }
  return runs;
}

/** Longest-prefix match so `/image-compress` beats `/images` and `/audio-files` beats `/audio` etc. */
export function routeToTab(pathname: string): SectionId | null {
  let best: { id: SectionId; len: number } | null = null;
  for (const section of SECTIONS) {
    for (const item of section.items) {
      const hit = pathname === item.to || pathname.startsWith(item.to + "/");
      if (hit && (!best || item.to.length > best.len)) {
        best = { id: section.id, len: item.to.length };
      }
    }
  }
  return best?.id ?? null;
}

/**
 * Human label for the current route ("Compress · Audio"), from `SECTIONS` so a
 * route outside the nav (e.g. a deliberately hidden page) yields no label.
 *
 * @public
 */
export function routeLabel(pathname: string): string | null {
  if (pathname === "/") return "Home";
  if (pathname === "/jobs") return "Jobs";
  if (pathname === "/settings") return "Settings";
  let best: { label: string; len: number } | null = null;
  for (const section of SECTIONS) {
    for (const item of section.items) {
      const hit = pathname === item.to || pathname.startsWith(item.to + "/");
      if (hit && (!best || item.to.length > best.len)) {
        best = { label: `${item.label} · ${section.label}`, len: item.to.length };
      }
    }
  }
  return best?.label ?? null;
}

/**
 * Every media page but the first is useless without a library of that type, so hide them
 * until one exists. The first item of each media section is its Files page, which says how to
 * add a folder when there is none.
 *
 * @public
 */
export function filterSectionItems(
  section: Section,
  hasVideoLibraries: boolean,
  hasImageLibraries: boolean,
  hasAudioLibraries = false,
): NavItem[] {
  if (section.id === "videos" && !hasVideoLibraries) return section.items.slice(0, 1);
  if (section.id === "images" && !hasImageLibraries) return section.items.slice(0, 1);
  if (section.id === "audio" && !hasAudioLibraries) return section.items.slice(0, 1);
  return section.items;
}

/** @public — items for an arbitrary section id (BottomBar → SectionSheet). */
export function sectionItemsById(
  id: SectionId,
  hasVideoLibraries: boolean,
  hasImageLibraries: boolean,
  hasAudioLibraries = false,
): NavItem[] {
  const section = SECTIONS.find((s) => s.id === id);
  if (!section) return [];
  return filterSectionItems(section, hasVideoLibraries, hasImageLibraries, hasAudioLibraries);
}

/** @public */
export function useSectionNav(): {
  activeTab: SectionId | null;
  section: Section;
  items: NavItem[];
  hasVideoLibraries: boolean;
  hasImageLibraries: boolean;
  hasAudioLibraries: boolean;
} {
  const { pathname } = useLocation();
  const activeTab = routeToTab(pathname);
  // SECTIONS is a statically non-empty literal, so SECTIONS[0] is always defined.
  const section = SECTIONS.find((s) => s.id === activeTab) ?? SECTIONS[0]!;

  const { data: videoLibraries = [] } = useQuery({
    queryKey: qk.libraries(),
    queryFn: () => api.getLibraries(),
    staleTime: 30_000,
  });
  const { data: imageLibraries = [] } = useQuery({
    queryKey: qk.imageLibraries(),
    queryFn: () => imageApi.listLibraries(),
    staleTime: 30_000,
  });
  const { data: audioLibraries = [] } = useQuery({
    queryKey: qk.audioLibraries(),
    queryFn: () => audioLibrariesApi.listLibraries(),
    staleTime: 30_000,
  });

  const hasVideoLibraries = videoLibraries.length > 0;
  const hasImageLibraries = imageLibraries.length > 0;
  const hasAudioLibraries = audioLibraries.length > 0;
  const items = filterSectionItems(
    section,
    hasVideoLibraries,
    hasImageLibraries,
    hasAudioLibraries,
  );
  return {
    activeTab,
    section,
    items,
    hasVideoLibraries,
    hasImageLibraries,
    hasAudioLibraries,
  };
}
