import { Fragment } from "react";
import { NavLink, useLocation } from "react-router";
import { Briefcase, Settings } from "lucide-react";
import { FitSheetContent } from "@/components/FitSheetContent";
import { Sheet, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import {
  SECTIONS,
  groupedItems,
  sectionItemsById,
  useSectionNav,
  type SectionId,
} from "./nav-config";
import { NavGroupHeading } from "./NavGroupHeading";
import { usePlaceLink } from "@/hooks/usePlaceLink";
import { cn } from "@/lib/utils";
import { SettingsLinks } from "./SettingsLinks";

/** @public — what the slide-out can list: a section's pages, or the Settings sections. */
export type SheetSection = SectionId | "settings";

const rowClass = (isActive: boolean) =>
  cn(
    "flex min-h-11 items-center gap-3 rounded-md px-3 py-2.5 text-sm transition-colors",
    isActive
      ? "bg-primary/10 text-primary font-medium"
      : "text-muted-foreground hover:bg-[hsl(var(--sidebar-accent))] hover:text-foreground",
  );

/** @public — mobile page picker for one section; opened by BottomBar. */
export function SectionSheet({
  sectionId,
  open,
  onOpenChange,
  onShowSettings,
}: {
  sectionId: SheetSection | null;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onShowSettings: () => void;
}) {
  const { hasVideoLibraries, hasImageLibraries, hasAudioLibraries } = useSectionNav();
  const onSettingsPage = useLocation().pathname === "/settings";
  const placeLink = usePlaceLink();
  const settings = sectionId === "settings";
  const section = sectionId ? SECTIONS.find((s) => s.id === sectionId) : null;
  const items =
    sectionId && sectionId !== "settings"
      ? sectionItemsById(sectionId, hasVideoLibraries, hasImageLibraries, hasAudioLibraries)
      : [];
  const label = settings ? "Settings" : section?.label;
  const close = () => onOpenChange(false);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <FitSheetContent side="left" className="w-72">
        <SheetTitle className="mt-1 px-3 text-xs font-medium uppercase tracking-widest text-muted-foreground">
          {label ?? "Navigation"}
        </SheetTitle>
        <SheetDescription className="sr-only">
          Pages in the {label ?? "current"} section.
        </SheetDescription>
        <nav className="mt-4 flex flex-col gap-1">
          {settings && <SettingsLinks rowClass={rowClass} onSelect={close} />}
          {groupedItems(items).map(({ group, items: run }) => (
            <Fragment key={group ?? ""}>
              {group && <NavGroupHeading>{group}</NavGroupHeading>}
              {run.map((item) => (
                <NavLink
                  key={item.to}
                  to={placeLink(item.to)}
                  onClick={close}
                  className={({ isActive }) => rowClass(isActive)}
                >
                  <item.icon className="h-4 w-4 shrink-0" />
                  {item.label}
                </NavLink>
              ))}
            </Fragment>
          ))}
          <div className="my-2 h-px bg-[hsl(var(--sidebar-border))]" />
          <NavLink to="/jobs" onClick={close} className={({ isActive }) => rowClass(isActive)}>
            <Briefcase className="h-4 w-4 shrink-0" />
            Jobs
          </NavLink>
          {!settings && (
            <button type="button" onClick={onShowSettings} className={rowClass(onSettingsPage)}>
              <Settings className="h-4 w-4 shrink-0" />
              Settings
            </button>
          )}
        </nav>
      </FitSheetContent>
    </Sheet>
  );
}
