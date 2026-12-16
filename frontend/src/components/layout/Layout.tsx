import { Suspense, useState } from "react";
import { Outlet } from "react-router";
import { PageSkeleton } from "@/components/Skeletons";
import { Header } from "./Header";
import { Sidebar } from "./Sidebar";
import { BottomBar } from "./BottomBar";
import { SectionSheet, type SheetSection } from "./SectionSheet";
import { CommandPalette } from "./CommandPalette";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";

export function Layout() {
  const [sheetSection, setSheetSection] = useState<SheetSection | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  useDocumentTitle();

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-background">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-100 focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-foreground"
      >
        Skip to content
      </a>
      <Header
        onOpenPalette={() => setPaletteOpen(true)}
        onOpenSettings={() => setSheetSection("settings")}
      />
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
      <div className="flex flex-1 overflow-hidden">
        <Sidebar className="hidden md:flex" />
        <main
          id="main-content"
          tabIndex={-1}
          // The phone's bottom bar is fixed over the page, so the page ends above it, and above
          // the selection bar while there is one.
          className="flex-1 overflow-y-auto px-safe-0 pb-(--bottom-nav-h) max-md:pb-[calc(var(--bottom-nav-h)+var(--selection-bar-room,0px))] outline-hidden"
        >
          <Suspense fallback={<PageSkeleton />}>
            <Outlet />
          </Suspense>
        </main>
      </div>
      <BottomBar onOpenSection={setSheetSection} />
      <SectionSheet
        sectionId={sheetSection}
        open={sheetSection !== null}
        onOpenChange={(v) => {
          if (!v) setSheetSection(null);
        }}
        onShowSettings={() => setSheetSection("settings")}
      />
    </div>
  );
}
