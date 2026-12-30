import { useEffect } from "react";
import { useNavigate } from "react-router";
import { Activity, House, Palette, Settings } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command";
import { ObservatoryMark } from "@/components/observatory/ObservatoryMark";
import { usePlaceLink } from "@/hooks/usePlaceLink";
import { useTheme } from "@/hooks/useTheme";
import { THEME_META } from "@/themes/registry";
import { SECTIONS, filterSectionItems, groupedItems, useSectionNav } from "./nav-config";

/**
 * Jump-to-anything palette. Pages come from `SECTIONS` (respecting which media
 * libraries exist), so a route that is deliberately kept out of the nav can't
 * appear here either. Opens with ⌘K / Ctrl+K or the header search button.
 */
export function CommandPalette({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const navigate = useNavigate();
  const { setTheme } = useTheme();
  const placeLink = usePlaceLink();
  const { hasVideoLibraries, hasImageLibraries, hasAudioLibraries } = useSectionNav();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        onOpenChange(!open);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onOpenChange]);

  const run = (action: () => void | Promise<void>) => {
    onOpenChange(false);
    void action();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="mx-4 border-0 bg-transparent p-0 shadow-none">
        <DialogTitle className="sr-only">Command palette</DialogTitle>
        <Command label="Command palette" className="h-auto rounded-lg border bg-card shadow-lg">
          <CommandInput placeholder="Jump to a page or run an action…" autoFocus />
          <CommandList>
            <CommandEmpty>No results.</CommandEmpty>
            {SECTIONS.flatMap((section) =>
              groupedItems(
                filterSectionItems(
                  section,
                  hasVideoLibraries,
                  hasImageLibraries,
                  hasAudioLibraries,
                ),
              ).map(({ group, items }) => (
                <CommandGroup
                  key={`${section.id}-${group ?? ""}`}
                  heading={group ? `${section.label} · ${group}` : section.label}
                >
                  {items.map((item) => (
                    <CommandItem
                      key={item.to}
                      value={`${section.label} ${item.label}`}
                      onSelect={() => run(() => navigate(placeLink(item.to)))}
                    >
                      <item.icon />
                      {item.label}
                    </CommandItem>
                  ))}
                </CommandGroup>
              )),
            )}
            <CommandSeparator />
            <CommandGroup heading="Actions">
              <CommandItem value="Open Home overview" onSelect={() => run(() => navigate("/"))}>
                <House />
                Home
              </CommandItem>
              <CommandItem
                value="Open Observatory"
                onSelect={() => run(() => navigate("/observatory"))}
              >
                <ObservatoryMark size={16} />
                Open Observatory
              </CommandItem>
              <CommandItem value="Open Jobs" onSelect={() => run(() => navigate("/jobs"))}>
                <Activity />
                Jobs
              </CommandItem>
              <CommandItem value="Open Settings" onSelect={() => run(() => navigate("/settings"))}>
                <Settings />
                Settings
              </CommandItem>
            </CommandGroup>
            <CommandGroup heading="Theme">
              {THEME_META.map((t) => (
                <CommandItem
                  key={t.id}
                  value={`Switch theme ${t.label} ${t.id}`}
                  onSelect={() => run(() => setTheme(t.id))}
                >
                  <Palette />
                  <span>{t.label}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
