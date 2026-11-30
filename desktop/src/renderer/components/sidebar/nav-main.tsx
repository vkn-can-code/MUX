import {
  Bookmark,
  Bug,
  CalendarDays,
  Download,
  History,
  Home,
  type LucideIcon,
  Search,
  Settings,
} from "lucide-react";
import React, { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";

import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/renderer/components/ui/sidebar";
import { cn } from "@/renderer/lib/utils";

type NavItem = {
  title: string;
  href: string;
  icon: LucideIcon;
};

type NavSection = {
  label: string;
  items: NavItem[];
};

const navSections: NavSection[] = [
  {
    label: "Browse",
    items: [
      { title: "Home", href: "/", icon: Home },
      { title: "Search", href: "/search", icon: Search },
      { title: "Schedule", href: "/schedule", icon: CalendarDays },
    ],
  },
  {
    label: "Library",
    items: [
      { title: "Bookmarks", href: "/bookmarks", icon: Bookmark },
      { title: "History", href: "/history", icon: History },
      { title: "Downloads", href: "/downloads", icon: Download },
    ],
  },
];

/** Shown in the sidebar footer, below the main sections. */
export const secondaryNavItems: NavItem[] = [
  { title: "Report a bug", href: "/bugs", icon: Bug },
  { title: "Settings", href: "/settings", icon: Settings },
];

/**
 * Active item: filled pill with full-strength text and a primary-colored icon.
 * (A left-edge bar got clipped into a stray "(" by the 32px collapsed button.)
 */
export const navButtonClass = cn(
  "h-9 gap-3 rounded-lg text-sidebar-foreground/70 transition-colors",
  "hover:text-sidebar-foreground",
  "data-[active=true]:bg-sidebar-accent data-[active=true]:text-sidebar-foreground data-[active=true]:[&_svg]:text-primary",
  // Collapsed: 32px button (fits the 48px rail's padding), 18px icon centered by padding.
  // Labels stay left-aligned and fade out, so the icon never shifts mid-animation.
  "group-data-[collapsible=icon]:!size-8 group-data-[collapsible=icon]:!p-[7px]"
);

/** Text inside a nav button: fades with the sidebar instead of popping. */
export const navLabelClass = cn(
  "whitespace-nowrap transition-[opacity,transform] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none",
  // Opening: labels slide in one after another (--i = item position).
  "[transition-delay:calc(var(--i,0)*22ms+50ms)]",
  // Closing: hide instantly, no stagger, so nothing lingers past the narrowing panel.
  "group-data-[collapsible=icon]:-translate-x-2 group-data-[collapsible=icon]:opacity-0 group-data-[collapsible=icon]:[transition-delay:0ms] group-data-[collapsible=icon]:duration-100"
);

export function isNavItemActive(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

const isActiveStatus = (status: string) => status === "downloading" || status === "queued";

/**
 * Number of downloads in progress. Loads the list once, then applies each progress
 * event locally: events arrive several times a second per download, and re-fetching
 * the whole list on each one was wasted IPC.
 */
function useActiveDownloadCount(): number {
  const [activeIds, setActiveIds] = useState<ReadonlySet<string>>(() => new Set());

  useEffect(() => {
    let cancelled = false;
    void window.download
      .getDownloads()
      .then((all) => {
        if (cancelled) return;
        setActiveIds(new Set(all.filter((d) => isActiveStatus(d.status)).map((d) => d.id)));
      })
      .catch(() => {
        // badge is optional
      });

    const unsubscribe = window.download.onProgress((item) => {
      setActiveIds((prev) => {
        const active = isActiveStatus(item.status);
        // Same membership: keep the old Set so React skips the re-render.
        if (active === prev.has(item.id)) return prev;
        const next = new Set(prev);
        if (active) next.add(item.id);
        else next.delete(item.id);
        return next;
      });
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  return activeIds.size;
}

export function NavItemLink({
  item,
  badge,
  index = 0,
}: {
  item: NavItem;
  badge?: number;
  /** Position in the sidebar, for the staggered label reveal. */
  index?: number;
}) {
  const { pathname } = useLocation();
  const hasBadge = badge != null && badge > 0;

  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        asChild
        isActive={isNavItemActive(pathname, item.href)}
        tooltip={hasBadge ? `${item.title} (${badge} active)` : item.title}
        className={navButtonClass}
      >
        <Link to={item.href}>
          <span className="relative flex shrink-0">
            <item.icon className="size-[18px]" />
            {hasBadge ? (
              // Dot on the icon when collapsed; the number badge is hidden in that mode.
              <span className="absolute -right-1 -top-1 hidden size-2 rounded-full bg-primary ring-2 ring-sidebar group-data-[collapsible=icon]:block" />
            ) : null}
          </span>
          <span className={navLabelClass} style={{ ["--i" as string]: index }}>
            {item.title}
          </span>
        </Link>
      </SidebarMenuButton>
      {hasBadge ? (
        <SidebarMenuBadge className="top-2 rounded-full bg-primary px-1.5 text-[11px] font-semibold text-primary-foreground peer-hover/menu-button:text-primary-foreground peer-data-[active=true]/menu-button:text-primary-foreground">
          {badge}
        </SidebarMenuBadge>
      ) : null}
    </SidebarMenuItem>
  );
}

export function NavMain() {
  const activeDownloadCount = useActiveDownloadCount();

  return (
    <>
      {navSections.map((section, sectionIndex) => (
        <SidebarGroup key={section.label} className="py-1">
          <SidebarGroupLabel className="text-[11px] font-semibold uppercase tracking-wider text-sidebar-foreground/45">
            {section.label}
          </SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu className="gap-0.5">
              {section.items.map((item, itemIndex) => (
                <NavItemLink
                  key={item.href}
                  item={item}
                  index={
                    navSections.slice(0, sectionIndex).reduce((n, s) => n + s.items.length, 0) +
                    itemIndex
                  }
                  badge={item.href === "/downloads" ? activeDownloadCount : undefined}
                />
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      ))}
    </>
  );
}
