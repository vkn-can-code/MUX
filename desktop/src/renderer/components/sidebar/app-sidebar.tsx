import { Pin, PinOff } from "lucide-react";
import React, { useEffect, useRef } from "react";
import { Link, useLocation } from "react-router-dom";

import { ProfileSwitcherItem } from "@/renderer/components/profile-switcher";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarSeparator,
  useSidebar,
} from "@/renderer/components/ui/sidebar";
import { useAniListStatus } from "@/renderer/hooks/use-anilist-status";
import { cn } from "@/renderer/lib/utils";

import { NavItemLink, NavMain, navButtonClass, navLabelClass, secondaryNavItems } from "./nav-main";

function AniListAccountItem() {
  const { status, loading } = useAniListStatus();
  const connected = status.connected;
  const name = connected ? status.username : "Connect AniList";
  const initial = connected ? status.username.charAt(0).toUpperCase() : "A";

  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        asChild
        size="lg"
        tooltip={connected ? `AniList: ${status.username}` : "Connect AniList in Settings"}
        className={cn(
          "h-12 gap-3 rounded-lg",
          "group-data-[collapsible=icon]:!size-8 group-data-[collapsible=icon]:!p-0"
        )}
      >
        <Link to="/settings">
          <span
            className={cn(
              "flex size-8 shrink-0 items-center justify-center rounded-lg text-sm font-semibold",
              connected
                ? "bg-primary text-primary-foreground"
                : "border border-dashed border-sidebar-foreground/30 text-sidebar-foreground/60"
            )}
            aria-hidden
          >
            {loading ? "" : initial}
          </span>
          <span className={cn("grid min-w-0 flex-1 text-left leading-tight", navLabelClass)}>
            <span className="truncate text-sm font-medium">{loading ? "AniList" : name}</span>
            <span className="truncate text-xs text-sidebar-foreground/55">
              {loading
                ? "Checking..."
                : connected
                  ? "AniList connected"
                  : "Sync lists and progress"}
            </span>
          </span>
        </Link>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}

function PinToggleItem() {
  const { open, toggleSidebar, setPeeking } = useSidebar();
  const Icon = open ? PinOff : Pin;
  const shortcut = navigator.platform.toLowerCase().includes("mac") ? "⌘B" : "Ctrl+B";

  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        onClick={() => {
          setPeeking(false);
          toggleSidebar();
        }}
        tooltip={`Pin sidebar (${shortcut})`}
        aria-label={open ? "Unpin sidebar" : "Pin sidebar open"}
        aria-pressed={open}
        className={navButtonClass}
      >
        <Icon className="size-[18px]" />
        <span className={cn("flex-1", navLabelClass)}>{open ? "Unpin" : "Pin sidebar"}</span>
        <kbd className={cn("text-[11px] text-sidebar-foreground/45", navLabelClass)}>
          {shortcut}
        </kbd>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}

/** Hover delay before peeking, so passing the pointer over the rail doesn't flash it open. */
const PEEK_OPEN_DELAY_MS = 120;
/** Grace period when leaving, so a slightly overshooting pointer doesn't snap it shut. */
const PEEK_CLOSE_DELAY_MS = 220;

/** Auto-collapse: the unpinned sidebar expands over the page on hover or keyboard focus. */
function usePeekHandlers() {
  const { open, setPeeking } = useSidebar();
  const { pathname } = useLocation();
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** When the window last regained focus (app switch), to ignore restored focus. */
  const lastWindowFocusRef = useRef(0);

  useEffect(() => {
    const onWindowFocus = () => {
      lastWindowFocusRef.current = Date.now();
    };
    // Also close any peek left open when the user switched away.
    const onWindowBlur = () => setPeeking(false);
    window.addEventListener("focus", onWindowFocus);
    window.addEventListener("blur", onWindowBlur);
    return () => {
      window.removeEventListener("focus", onWindowFocus);
      window.removeEventListener("blur", onWindowBlur);
    };
  }, [setPeeking]);

  const schedule = (value: boolean, delay: number) => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      setPeeking(value);
    }, delay);
  };

  // Picking a page closes the peek so it doesn't stay over the new content.
  useEffect(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    setPeeking(false);
  }, [pathname, setPeeking]);

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    []
  );

  if (open) return {};
  return {
    onMouseEnter: () => schedule(true, PEEK_OPEN_DELAY_MS),
    onMouseLeave: () => schedule(false, PEEK_CLOSE_DELAY_MS),
    // Keyboard focus only (Tab). Switching back to the app (Alt/Cmd+Tab) restores
    // focus to the last-clicked sidebar link; that must not open the sidebar.
    onFocus: (event: React.FocusEvent<HTMLDivElement>) => {
      const justActivated = Date.now() - lastWindowFocusRef.current < 300;
      if (!justActivated && (event.target as HTMLElement).matches(":focus-visible")) {
        schedule(true, 0);
      }
    },
    onBlur: (event: React.FocusEvent<HTMLDivElement>) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
        schedule(false, 0);
      }
    },
  };
}

export function AppSidebar({ ...props }: React.ComponentProps<typeof Sidebar>) {
  // The watch page keeps the sidebar unpinned, so the pin toggle would do nothing there.
  const isWatchPage = useLocation().pathname === "/watch";
  const peekHandlers = usePeekHandlers();
  const { peeking, setPeeking } = useSidebar();
  return (
    <>
      {/*
      Dims the page while the sidebar peeks; clicking it closes the peek. Always
      mounted and faded by opacity only, so showing it costs a composite, not a paint.
    */}
      <div
        aria-hidden
        onClick={() => setPeeking(false)}
        className={cn(
          "fixed inset-0 top-12 z-30 bg-black/35 transition-opacity duration-300 motion-reduce:transition-none",
          peeking ? "opacity-100" : "pointer-events-none opacity-0"
        )}
      />
      <Sidebar
        collapsible="icon"
        {...props}
        {...peekHandlers}
        // Starts below the 48px titlebar so the peek overlay never covers it.
        className="top-12 h-[calc(100svh-3rem)] bg-sidebar"
      >
        <SidebarContent className="pt-2">
          <NavMain />
        </SidebarContent>
        <SidebarFooter className="gap-1 pb-3">
          <SidebarMenu className="gap-0.5">
            {secondaryNavItems.map((item, i) => (
              <NavItemLink key={item.href} item={item} index={6 + i} />
            ))}
            {isWatchPage ? null : <PinToggleItem />}
          </SidebarMenu>
          <SidebarSeparator className="mx-0 my-1" />
          <SidebarMenu>
            <ProfileSwitcherItem labelClassName={navLabelClass} />
            <AniListAccountItem />
          </SidebarMenu>
        </SidebarFooter>
      </Sidebar>
    </>
  );
}
