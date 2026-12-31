import { lazy, Suspense, type ComponentType } from "react";
import { BrowserRouter, Navigate, Routes, Route } from "react-router";
import { QueryClientProvider } from "@tanstack/react-query";
import { queryClient } from "@/lib/queryClient";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ConfirmProvider } from "@/components/ConfirmProvider";
import { Layout } from "@/components/layout/Layout";
import { ObservatoryLayout } from "@/components/observatory/ObservatoryLayout";
import { AuthGate } from "@/components/auth/AuthGate";

// Pages are named exports, so adapt each to the `default` shape React.lazy wants.
function page<K extends string>(load: () => Promise<Record<K, ComponentType>>, name: K) {
  return lazy(async () => ({ default: (await load())[name] }));
}

const Home = page(() => import("@/pages/Home"), "Home");
const Files = page(() => import("@/pages/Files"), "Files");
const Jobs = page(() => import("@/pages/Jobs"), "Jobs");
const Settings = page(() => import("@/pages/Settings"), "Settings");
const NotFound = page(() => import("@/pages/NotFound"), "NotFound");
const Originals = page(() => import("@/pages/Originals"), "Originals");
const Duplicates = page(() => import("@/pages/Duplicates"), "Duplicates");
const Identify = page(() => import("@/pages/Identify"), "Identify");
const Subtitles = page(() => import("@/pages/Subtitles"), "Subtitles");
const Downloads = page(() => import("@/pages/Downloads"), "Downloads");
const Organize = page(() => import("@/pages/Organize"), "Organize");
const AudioControls = page(() => import("@/pages/AudioControls"), "AudioControls");
const Galleries = page(() => import("@/pages/Galleries"), "Galleries");
const CustomShows = page(() => import("@/pages/CustomShows"), "CustomShows");
const CustomShow = page(() => import("@/pages/CustomShow"), "CustomShow");
const CustomShowReview = page(() => import("@/pages/CustomShowReview"), "CustomShowReview");
const Compress = page(() => import("@/pages/Compress"), "Compress");
const Toolbox = page(() => import("@/pages/Toolbox"), "Toolbox");
const Splice = page(() => import("@/pages/Splice"), "Splice");
const Images = page(() => import("@/pages/Images"), "Images");
const ImageDuplicates = page(() => import("@/pages/ImageDuplicates"), "ImageDuplicates");
const ImageCompress = page(() => import("@/pages/ImageCompress"), "ImageCompress");
const ImageUpscale = page(() => import("@/pages/ImageUpscale"), "ImageUpscale");
const ImageOriginals = page(() => import("@/pages/ImageOriginals"), "ImageOriginals");
const AudioFiles = page(() => import("@/pages/AudioFiles"), "AudioFiles");
const AudioDuplicates = page(() => import("@/pages/AudioDuplicates"), "AudioDuplicates");
const AudioCompress = page(() => import("@/pages/AudioCompress"), "AudioCompress");
const AudioToolbox = page(() => import("@/pages/AudioToolbox"), "AudioToolbox");
const AudioOriginals = page(() => import("@/pages/AudioOriginals"), "AudioOriginals");
const ObservatoryLibrary = page(() => import("@/pages/observatory/Library"), "Library");
const ObservatoryFolders = page(() => import("@/pages/observatory/Folders"), "Folders");
const ObservatoryAudio = page(() => import("@/pages/observatory/Audio"), "Audio");
const ObservatoryNotFound = page(() => import("@/pages/observatory/NotFound"), "NotFound");

// Dev-only: keeps the devtools bundle out of the production build entirely.
const Devtools = import.meta.env.DEV
  ? lazy(async () => ({
      default: (await import("@tanstack/react-query-devtools")).ReactQueryDevtools,
    }))
  : null;

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <ConfirmProvider>
          <TooltipProvider delayDuration={200}>
            {/* Toasts clear the phone's bottom bar and the home indicator, and the audio dock
                that sits on that bar while Observatory plays (--dock-room). */}
            <Toaster
              offset={{ bottom: "calc(var(--bottom-nav-h) + var(--dock-room, 0px) + 1.5rem)" }}
              mobileOffset={{ bottom: "calc(var(--bottom-nav-h) + var(--dock-room, 0px) + 1rem)" }}
            />
            <AuthGate>
              <Routes>
                {/* Rendered by the gate while signed out; once in, these just lead home. */}
                <Route path="/login" element={<Navigate to="/" replace />} />
                <Route path="/setup" element={<Navigate to="/" replace />} />
                <Route element={<Layout />}>
                  <Route path="/" element={<Home />} />
                  <Route path="/libraries" element={<Navigate to="/files" replace />} />
                  <Route path="/files" element={<Files />} />
                  <Route path="/originals" element={<Originals />} />
                  <Route path="/duplicates" element={<Duplicates />} />
                  <Route path="/identify" element={<Identify />} />
                  <Route path="/subtitles" element={<Subtitles />} />
                  <Route path="/downloads" element={<Downloads />} />
                  <Route path="/organize" element={<Organize />} />
                  <Route path="/audio-controls" element={<AudioControls />} />
                  <Route path="/galleries" element={<Galleries />} />
                  <Route path="/custom-shows" element={<CustomShows />} />
                  <Route path="/custom-shows/:id" element={<CustomShow />} />
                  <Route path="/custom-shows/:id/review" element={<CustomShowReview />} />
                  <Route path="/compress" element={<Compress />} />
                  <Route path="/toolbox" element={<Toolbox />} />
                  <Route path="/splice" element={<Splice />} />
                  <Route path="/image-libraries" element={<Navigate to="/images" replace />} />
                  <Route path="/images" element={<Images />} />
                  <Route path="/image-duplicates" element={<ImageDuplicates />} />
                  <Route path="/image-compress" element={<ImageCompress />} />
                  <Route path="/image-upscale" element={<ImageUpscale />} />
                  <Route path="/image-originals" element={<ImageOriginals />} />
                  <Route path="/audio-libraries" element={<Navigate to="/audio-files" replace />} />
                  <Route path="/audio-files" element={<AudioFiles />} />
                  <Route path="/audio-duplicates" element={<AudioDuplicates />} />
                  <Route path="/audio-compress" element={<AudioCompress />} />
                  <Route path="/audio-toolbox" element={<AudioToolbox />} />
                  <Route path="/audio-originals" element={<AudioOriginals />} />
                  <Route path="/jobs" element={<Jobs />} />
                  <Route path="/settings" element={<Settings />} />
                  <Route path="*" element={<NotFound />} />
                </Route>
                {/* Observatory has its own shell, apart from Parallax's Layout */}
                <Route element={<ObservatoryLayout />}>
                  <Route path="/observatory" element={<ObservatoryLibrary />} />
                  <Route path="/observatory/folders" element={<ObservatoryFolders />} />
                  <Route path="/observatory/audio" element={<ObservatoryAudio />} />
                  <Route path="/observatory/*" element={<ObservatoryNotFound />} />
                </Route>
              </Routes>
            </AuthGate>
          </TooltipProvider>
        </ConfirmProvider>
      </BrowserRouter>
      {Devtools && (
        <Suspense fallback={null}>
          <Devtools initialIsOpen={false} />
        </Suspense>
      )}
    </QueryClientProvider>
  );
}
