import { useCallback, useEffect, useState } from "react";

import type { ProfilesState } from "@/shared/profile-types";

/** Profiles list and the active profile. Switching reloads the window. */
export function useProfiles() {
  const [state, setState] = useState<ProfilesState | null>(null);

  useEffect(() => {
    let cancelled = false;
    void window.profiles.get().then((s) => {
      if (!cancelled) setState(s);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const create = useCallback(
    async (name: string) => setState(await window.profiles.create(name)),
    []
  );
  const rename = useCallback(
    async (id: string, name: string) => setState(await window.profiles.rename(id, name)),
    []
  );
  const remove = useCallback(async (id: string) => setState(await window.profiles.remove(id)), []);
  const switchTo = useCallback((id: string) => window.profiles.switchTo(id), []);

  const active = state?.profiles.find((p) => p.id === state.activeId) ?? null;
  return { state, active, create, rename, remove, switchTo };
}
