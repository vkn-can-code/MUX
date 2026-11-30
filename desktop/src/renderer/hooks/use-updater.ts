import { useEffect, useState } from "react";

import type { UpdaterState } from "@/shared/app-update-types";

/** Updater state, pushed from the main process (no polling). */
export function useUpdater(): UpdaterState | null {
  const [state, setState] = useState<UpdaterState | null>(null);
  useEffect(() => {
    let cancelled = false;
    void window.app.updater.getState().then((s) => {
      if (!cancelled) setState(s);
    });
    const unsubscribe = window.app.updater.onState(setState);
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);
  return state;
}
