import { HomeLayout } from "fumadocs-ui/layouts/home";
import { FixedTheme } from "@/components/observatory/fixed-theme";
import { baseOptions } from "@/lib/layout.shared";
import type { ReactNode } from "react";
import "./observatory.css";

// Runs while the page is still being parsed, so the first paint is already OLED. It never touches storage.
const pinScript = `document.documentElement.dataset.theme="oled";document.documentElement.classList.add("ob-page")`;

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: pinScript }} />
      <FixedTheme />
      <HomeLayout {...baseOptions(true)}>{children}</HomeLayout>
    </>
  );
}
