import { Lock } from "lucide-react";
import React from "react";

import { PinEntry } from "@/renderer/components/pin-entry";
import { ProfileAvatar } from "@/renderer/components/profile-switcher";
import { switchToProfile } from "@/renderer/lib/profile-actions";
import type { ProfilesState } from "@/shared/profile-types";

/**
 * Shown instead of the app when it opens on a profile with a PIN. Enter the PIN,
 * or pick another profile (which asks for its own PIN if it has one).
 */
export function LockScreen({ state }: { state: ProfilesState }) {
  const active = state.profiles.find((p) => p.id === state.activeId);
  if (!active) return null;
  const others = state.profiles.filter((p) => p.id !== active.id);

  return (
    <div className="fixed inset-0 z-[100] flex flex-col items-center justify-center gap-8 bg-background p-6">
      {/* Lets the window be moved while locked. */}
      <div className="draglayer fixed inset-x-0 top-0 h-12 bg-transparent" aria-hidden />
      <div className="flex flex-col items-center gap-3 text-center">
        <ProfileAvatar profile={active} className="size-16 text-2xl" />
        <h1 className="flex items-center gap-2 text-xl font-semibold tracking-tight">
          <Lock className="h-4 w-4 text-muted-foreground" aria-hidden />
          {active.name}
        </h1>
        <p className="text-sm text-muted-foreground">Enter the PIN for this profile.</p>
      </div>

      <PinEntry label={`${active.name}'s PIN`} onSubmit={(pin) => window.profiles.unlock(pin)} />

      {others.length > 0 ? (
        <div className="flex flex-col items-center gap-3">
          <p className="text-xs text-muted-foreground">Or switch to</p>
          <div className="flex flex-wrap justify-center gap-2">
            {others.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => void switchToProfile(p)}
                className="flex items-center gap-2 rounded-full border border-border py-1 pl-1 pr-3 text-sm transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <ProfileAvatar profile={p} className="size-6 text-xs" />
                {p.name}
                {p.locked ? <Lock className="h-3 w-3 text-muted-foreground" aria-hidden /> : null}
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
