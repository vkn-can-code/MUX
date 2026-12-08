import React, { Suspense, useEffect, useState } from "react";
import { Outlet, useLocation, useNavigate } from "react-router-dom";

import { AppFooter } from "@/renderer/components/app-footer";
import { ErrorBoundary } from "@/renderer/components/error-boundary";
import { OfflineNotice, OfflineShell } from "@/renderer/components/offline-mode";
import { AppSidebar } from "@/renderer/components/sidebar/app-sidebar";
import { Titlebar } from "@/renderer/components/titlebar";
import { SidebarInset, SidebarProvider } from "@/renderer/components/ui/sidebar";
import { UpdatePrompt } from "@/renderer/components/update-prompt";
import { useOffline } from "@/renderer/hooks/use-offline";
import { cn } from "@/renderer/lib/utils";

/** Pinned = stays expanded. Unpinned (default) = icon rail that expands on hover. */
const SIDEBAR_PINNED_STORAGE_KEY = "oa:sidebarPinned";

function readSidebarOpen(): boolean {
  try {
    return window.localStorage.getItem(SIDEBAR_PINNED_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function writeSidebarOpen(open: boolean): void {
  try {
    window.localStorage.setItem(SIDEBAR_PINNED_STORAGE_KEY, open ? "1" : "0");
  } catch {
    // Storage unavailable; the choice still applies for this session.
  }
}

export default function SidebarLayout() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const isWatchPage = pathname === "/watch";
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(readSidebarOpen);
  const { online, offlineMode, setOfflineMode } = useOffline();
  const [offlineNoticeDismissed, setOfflineNoticeDismissed] = useState(false);

  // A new outage shows the notice again.
  useEffect(() => {
    if (online) setOfflineNoticeDismissed(false);
  }, [online]);

  // Battery saver: one class on <html> turns off animation, transitions, and blur.
  useEffect(() => {
    document.documentElement.classList.toggle("oa-saver", offlineMode);
  }, [offlineMode]);

  // Offline mode shows only the downloads library (Settings stays reachable).
  const showOfflineShell = offlineMode && pathname !== "/settings";

  const page = (
    // Keyed by route: navigating away from a crashed page clears the error.
    <ErrorBoundary key={pathname} onGoHome={() => void navigate("/")}>
      {/* Shown for the moment a code-split page is loading on first visit. */}
      <Suspense fallback={<div className="min-h-[50vh]" aria-busy="true" />}>
        {showOfflineShell ? (
          <OfflineShell online={online} onExit={() => setOfflineMode(false)} />
        ) : (
          <Outlet />
        )}
      </Suspense>
    </ErrorBoundary>
  );

  return (
    // The watch page is never pinned, to leave room for the video (hover still peeks).
    <SidebarProvider
      open={isWatchPage ? false : sidebarOpen}
      onOpenChange={(open) => {
        if (isWatchPage) return;
        setSidebarOpen(open);
        writeSidebarOpen(open);
      }}
    >
      <Titlebar className="oa-hide-in-mini border-border border-b" />
      {showOfflineShell ? null : <AppSidebar />}
      {offlineMode ? null : <UpdatePrompt />}
      {!online && !offlineMode && !offlineNoticeDismissed ? (
        <OfflineNotice
          onEnableOfflineMode={() => setOfflineMode(true)}
          onDismiss={() => setOfflineNoticeDismissed(true)}
        />
      ) : null}
      <SidebarInset className="pt-12 overflow-x-hidden flex flex-col h-screen overflow-hidden">
        <main
          className={cn(
            "flex-1 min-h-0",
            isWatchPage ? "flex flex-col overflow-hidden" : "overflow-y-auto"
          )}
        >
          {isWatchPage ? (
            page
          ) : (
            // Fills the window so the footer sits at the bottom on short pages.
            <div className="flex min-h-full flex-col">
              <div className="flex-1">{page}</div>
              <AppFooter />
            </div>
          )}
        </main>
      </SidebarInset>
    </SidebarProvider>
  );
}
