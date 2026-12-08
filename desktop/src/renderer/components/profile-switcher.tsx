import { Check, Lock, Users } from "lucide-react";
import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/renderer/components/ui/dropdown-menu";
import { SidebarMenuButton, SidebarMenuItem, useSidebar } from "@/renderer/components/ui/sidebar";
import { useProfiles } from "@/renderer/hooks/use-profiles";
import { switchToProfile } from "@/renderer/lib/profile-actions";
import { cn } from "@/renderer/lib/utils";
import type { Profile } from "@/shared/profile-types";

export function ProfileAvatar({ profile, className }: { profile: Profile; className?: string }) {
  return (
    <span
      className={cn(
        "flex size-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold text-black",
        className
      )}
      style={{ backgroundColor: profile.color }}
      aria-hidden
    >
      {profile.name.charAt(0).toUpperCase()}
    </span>
  );
}

/** Sidebar profile switcher; shown once there's more than one profile. */
export function ProfileSwitcherItem({
  labelClassName,
  onMenuOpenChange,
}: {
  labelClassName?: string;
  /** Lets the auto-collapsing sidebar stay open while the menu is open. */
  onMenuOpenChange?: (open: boolean) => void;
}) {
  const { state, active } = useProfiles();
  const navigate = useNavigate();
  const { open: pinned, peeking } = useSidebar();
  const [menuOpen, setMenuOpen] = useState(false);

  const changeMenuOpen = (next: boolean) => {
    setMenuOpen(next);
    onMenuOpenChange?.(next);
  };

  // The sidebar collapsed some other way (Cmd+B, a new page): close the menu with it,
  // so it doesn't float next to a closed sidebar.
  useEffect(() => {
    if (!pinned && !peeking && menuOpen) changeMenuOpen(false);
  }, [pinned, peeking]);

  if (!state || !active || state.profiles.length < 2) return null;

  return (
    <SidebarMenuItem>
      <DropdownMenu open={menuOpen} onOpenChange={changeMenuOpen}>
        <DropdownMenuTrigger asChild>
          <SidebarMenuButton
            size="lg"
            tooltip={`Profile: ${active.name}`}
            className="h-12 gap-3 rounded-lg group-data-[collapsible=icon]:!size-8 group-data-[collapsible=icon]:!p-0"
          >
            <ProfileAvatar profile={active} />
            <span className={cn("grid min-w-0 flex-1 text-left leading-tight", labelClassName)}>
              <span className="truncate text-sm font-medium">{active.name}</span>
              <span className="truncate text-xs text-sidebar-foreground/55">Switch profile</span>
            </span>
          </SidebarMenuButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="right" align="end" className="w-56">
          <DropdownMenuLabel>Profiles</DropdownMenuLabel>
          {state.profiles.map((p) => (
            <DropdownMenuItem
              key={p.id}
              className="gap-2"
              onSelect={() => {
                if (p.id !== state.activeId) void switchToProfile(p);
              }}
            >
              <ProfileAvatar profile={p} className="size-6 text-xs" />
              <span className="flex-1 truncate">{p.name}</span>
              {p.locked && p.id !== state.activeId ? (
                <Lock className="h-3.5 w-3.5 text-muted-foreground" aria-label="Has a PIN" />
              ) : null}
              {p.id === state.activeId ? <Check className="h-4 w-4" /> : null}
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem className="gap-2" onSelect={() => void navigate("/settings#profiles")}>
            <Users className="h-4 w-4" />
            Manage profiles
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </SidebarMenuItem>
  );
}
