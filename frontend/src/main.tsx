import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/geist/wght.css";
import "@fontsource-variable/geist-mono/wght.css";
import "./index.css";
import App from "./App";
import { ThemeProvider } from "@/components/ThemeProvider";
import { reloadForMissingCode } from "@/lib/reloadPage";

// Out here, because a page that fails to load takes the whole React tree down with it.
window.addEventListener("vite:preloadError", () => void reloadForMissingCode());

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider>
      <App />
    </ThemeProvider>
  </StrictMode>,
);
