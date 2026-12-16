import { useEffect, useState } from "react";
import { useLocation, useSearchParams } from "react-router";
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
import { GeneralTab } from "@/components/settings/GeneralTab";
import { LibrariesTab } from "@/components/settings/LibrariesTab";
import { TranscodingTab } from "@/components/settings/TranscodingTab";
import { SubtitlesTab } from "@/components/settings/SubtitlesTab";
import { CredentialsTab } from "@/components/settings/CredentialsTab";
import { HardwareTab } from "@/components/settings/HardwareTab";
import { ModelsTab } from "@/components/settings/ModelsTab";
import { DownloadsTab } from "@/components/settings/DownloadsTab";
import { CreditsTab } from "@/components/settings/CreditsTab";
import { MaintenanceTab } from "@/components/settings/MaintenanceTab";
import { PageTitle } from "@/components/PageTitle";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useIsDesktop } from "@/hooks/useIsDesktop";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

const TABS = [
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

type TabId = (typeof TABS)[number]["id"];

const ACCOUNT_HASH = "#account";

/**
 * Centres the open tab in the desktop tab strip, which scrolls sideways where the tabs do not
 * fit (a phone has a dropdown instead).
 * A ref callback: it runs when the open tab changes. Sets only the strip's own scroll, so it
 * never moves the page.
 */
function centreTab(tab: HTMLElement | null) {
  const strip = tab?.parentElement;
  if (strip) strip.scrollLeft = tab.offsetLeft - (strip.clientWidth - tab.offsetWidth) / 2;
}

/**
 * Thin tab router. Each tab owns its own `qk.settings()` read, `useForm` +
 * zod schema, and a per-tab Save that PATCHes only its slice of the settings
 * body (see `components/settings/useSettingsForm.ts`).
 */
export function Settings() {
  const [searchParams] = useSearchParams();
  const { hash, key } = useLocation();
  const initialTab =
    hash === ACCOUNT_HASH ? "general" : ((searchParams.get("tab") as TabId | null) ?? "general");
  const [activeTab, setActiveTab] = useState<TabId>(initialTab);
  const isDesktop = useIsDesktop();

  // The header menu's "Account settings" links to /settings#account: show General, bring the
  // Account card into view and move keyboard focus onto it (so a keyboard user does not end up
  // back on the menu button). The card appears once the sign-in status has rendered, so look
  // for it for a few frames instead of assuming it is there. Keyed on the navigation too, so
  // choosing the link again from another tab works although the hash did not change.
  useEffect(() => {
    if (hash !== ACCOUNT_HASH) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setActiveTab("general");
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    let tries = 0;
    let frame = 0;
    const reveal = () => {
      const card = document.getElementById("account");
      if (card) {
        card.scrollIntoView({ block: "start", behavior: reduced ? "auto" : "smooth" });
        card.focus({ preventScroll: true });
      } else if (++tries < 30) frame = requestAnimationFrame(reveal);
    };
    frame = requestAnimationFrame(reveal);
    return () => cancelAnimationFrame(frame);
  }, [hash, key]);

  const panel = (
    <>
      {activeTab === "general" && <GeneralTab />}
      {activeTab === "libraries" && <LibrariesTab />}
      {activeTab === "transcoder" && <TranscodingTab />}
      {activeTab === "subtitles" && <SubtitlesTab />}
      {activeTab === "credentials" && <CredentialsTab />}
      {activeTab === "ai" && <ModelsTab />}
      {activeTab === "hardware" && <HardwareTab />}
      {activeTab === "downloads" && <DownloadsTab />}
      {activeTab === "maintenance" && <MaintenanceTab />}
      {activeTab === "credits" && <CreditsTab />}
    </>
  );

  return (
    <div className="p-4 md:p-8 space-y-6">
      <div>
        <PageTitle>Settings</PageTitle>
        <p className="text-sm text-muted-foreground mt-1">Configure Parallax behaviour.</p>
      </div>

      {isDesktop ? (
        <Tabs
          value={activeTab}
          onValueChange={(v) => setActiveTab(v as TabId)}
          className="space-y-6"
        >
          <div className="border-b border-border">
            {/* Pulled down over the line, so the open tab's underline covers it. */}
            <TabsList className="relative -mb-px flex w-full justify-start gap-1 overflow-x-auto rounded-none bg-transparent p-0">
              {TABS.map((tab) => (
                <TabsTrigger
                  key={tab.id}
                  value={tab.id}
                  ref={activeTab === tab.id ? centreTab : undefined}
                  className="shrink-0 gap-1.5 rounded-none border-b-2 border-transparent px-4 py-2 text-sm focus-visible:ring-inset data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none pointer-coarse:min-h-11"
                >
                  <tab.icon className="h-3.5 w-3.5" />
                  {tab.label}
                </TabsTrigger>
              ))}
            </TabsList>
          </div>
          <TabsContent value={activeTab} className="mt-0">
            {panel}
          </TabsContent>
        </Tabs>
      ) : (
        <>
          <Select value={activeTab} onValueChange={(v) => setActiveTab(v as TabId)}>
            <SelectTrigger aria-label="Settings section">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {TABS.map(({ id, label, icon: Icon }) => (
                <SelectItem key={id} value={id}>
                  <span className="flex items-center gap-2">
                    <Icon className="h-3.5 w-3.5" />
                    {label}
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {panel}
        </>
      )}
    </div>
  );
}
