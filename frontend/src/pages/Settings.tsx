import { useEffect } from "react";
import { useLocation } from "react-router";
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
import { ACCOUNT_HASH, useSettingsSection } from "@/components/layout/settings-nav";

/**
 * Shows the section the address names; the sidebar (a slide-out list on a phone) switches it.
 * Each tab owns its own `qk.settings()` read, `useForm` + zod schema, and a per-tab Save that
 * PATCHes only its slice of the settings body (see `components/settings/useSettingsForm.ts`).
 */
export function Settings() {
  const { hash, key } = useLocation();
  const section = useSettingsSection();

  // The page scrolls inside <main>, which keeps its position from one section to the next.
  useEffect(() => {
    document.getElementById("main-content")?.scrollTo?.(0, 0);
  }, [section.id]);

  // The header menu's "Account settings" links to /settings#account: bring the Account card
  // into view and move keyboard focus onto it (so a keyboard user does not end up back on the
  // menu button). The card appears once the sign-in status has rendered, so look for it for a
  // few frames instead of assuming it is there. Keyed on the navigation too, so choosing the
  // link again works although the hash did not change.
  useEffect(() => {
    if (hash !== ACCOUNT_HASH) return;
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

  return (
    <div className="p-4 md:p-8 space-y-6">
      <PageTitle>{section.label}</PageTitle>
      {section.id === "general" && <GeneralTab />}
      {section.id === "libraries" && <LibrariesTab />}
      {section.id === "transcoder" && <TranscodingTab />}
      {section.id === "subtitles" && <SubtitlesTab />}
      {section.id === "credentials" && <CredentialsTab />}
      {section.id === "ai" && <ModelsTab />}
      {section.id === "hardware" && <HardwareTab />}
      {section.id === "downloads" && <DownloadsTab />}
      {section.id === "maintenance" && <MaintenanceTab />}
      {section.id === "credits" && <CreditsTab />}
    </div>
  );
}
