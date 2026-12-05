// MUX display type (bundled, works offline).
import "@fontsource/space-grotesk/500.css";
import "@fontsource/space-grotesk/700.css";
import React, { lazy, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { useTranslation } from "react-i18next";
import { HashRouter, Route, Routes } from "react-router-dom";

import { ErrorBoundary } from "@/renderer/components/error-boundary";
import { LockScreen } from "@/renderer/components/lock-screen";
import { PinPromptHost } from "@/renderer/components/pin-prompt";
import { ScrollToTop } from "@/renderer/components/scroll-to-top";
import { SplashScreen } from "@/renderer/components/splash-screen";
import { initI18n } from "@/renderer/helpers/i18n/i18n";
import { updateAppLanguage } from "@/renderer/helpers/i18n/language-helpers";
import { applyStoredThemeClass, syncThemeWithLocal } from "@/renderer/helpers/theme/theme-helper";
import SidebarLayout from "@/renderer/layouts/sidebar-layout";
import { loadIncognito } from "@/renderer/lib/incognito";
import { applySubtitleStyle } from "@/renderer/lib/subtitle-preferences";
import { WelcomePage } from "@/renderer/pages/welcome-page";
import type { ProfilesState } from "@/shared/profile-types";

/*
 * Pages other than Home load on first visit (code-split), so startup parses and
 * keeps less JavaScript. Home stays eager: it is the first screen.
 */
const BugsPage = lazy(() =>
  import("@/renderer/pages/bugs-page").then((m) => ({ default: m.BugsPage }))
);
const HistoryPage = lazy(() =>
  import("@/renderer/pages/history-page").then((m) => ({ default: m.HistoryPage }))
);
const BookmarksPage = lazy(() =>
  import("@/renderer/pages/bookmarks-page").then((m) => ({ default: m.BookmarksPage }))
);
const DownloadsPage = lazy(() =>
  import("@/renderer/pages/downloads-page").then((m) => ({ default: m.DownloadsPage }))
);
const PlayerPage = lazy(() =>
  import("@/renderer/pages/player-page").then((m) => ({ default: m.PlayerPage }))
);
const SearchPage = lazy(() =>
  import("@/renderer/pages/search-page").then((m) => ({ default: m.SearchPage }))
);
const SchedulePage = lazy(() =>
  import("@/renderer/pages/schedule-page").then((m) => ({ default: m.SchedulePage }))
);
const SettingsPage = lazy(() =>
  import("@/renderer/pages/settings-page").then((m) => ({ default: m.SettingsPage }))
);
const ShowDetailsPage = lazy(() =>
  import("@/renderer/pages/show-details-page").then((m) => ({ default: m.ShowDetailsPage }))
);
const WatchPage = lazy(() =>
  import("@/renderer/pages/watch-page").then((m) => ({ default: m.WatchPage }))
);

export default function App() {
  const { i18n } = useTranslation();
  // Profiles with a PIN: the app stays behind the lock screen until it's entered.
  const [profiles, setProfiles] = useState<ProfilesState | null>(null);
  useEffect(() => {
    void window.profiles
      .get()
      .then(setProfiles)
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    void syncThemeWithLocal();
    // Confirms the cached incognito state (it decides the light theme).
    void loadIncognito();
    // Subtitle look from Settings (a small video::cue stylesheet).
    applySubtitleStyle();
    void updateAppLanguage(i18n);
  }, []);

  if (profiles?.activeLocked) {
    return (
      <ErrorBoundary scope="MUX">
        <LockScreen state={profiles} />
        <PinPromptHost />
      </ErrorBoundary>
    );
  }

  return (
    <ErrorBoundary scope="MUX">
      <PinPromptHost />
      <HashRouter>
        <SplashScreen />
        <ScrollToTop />
        <Routes>
          <Route element={<SidebarLayout />}>
            <Route path="/" element={<WelcomePage />} />
            <Route path="/search" element={<SearchPage />} />
            <Route path="/schedule" element={<SchedulePage />} />
            <Route path="/bookmarks" element={<BookmarksPage />} />
            <Route path="/history" element={<HistoryPage />} />
            <Route path="/downloads" element={<DownloadsPage />} />
            <Route path="/bugs" element={<BugsPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/show/:id" element={<ShowDetailsPage />} />
            <Route path="/watch" element={<WatchPage />} />
            <Route path="/player" element={<PlayerPage />} />
          </Route>
        </Routes>
      </HashRouter>
    </ErrorBoundary>
  );
}

void initI18n();
applyStoredThemeClass();

const root = createRoot(document.getElementById("app"));
root.render(<App />);
