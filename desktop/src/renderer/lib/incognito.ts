import { useSyncExternalStore } from "react";

import { applyIncognitoTheme } from "@/renderer/helpers/theme/theme-helper";

/**
 * Incognito state shared by the whole renderer (Settings switch, sidebar pill,
 * light theme). The main process store is the source of truth; localStorage
 * keeps a copy so the first paint already has the right theme.
 */
const CACHE_KEY = "privacy.incognito";

let enabled = localStorage.getItem(CACHE_KEY) === "1";
const listeners = new Set<() => void>();

function update(next: boolean) {
  localStorage.setItem(CACHE_KEY, next ? "1" : "0");
  applyIncognitoTheme(next);
  if (next === enabled) return;
  enabled = next;
  listeners.forEach((listener) => listener());
}

export function isIncognitoCached(): boolean {
  return enabled;
}

/** Reads the saved setting from the main process (call once at startup). */
export async function loadIncognito(): Promise<boolean> {
  update(await window.privacy.getIncognito());
  return enabled;
}

export async function setIncognito(next: boolean): Promise<boolean> {
  update(await window.privacy.setIncognito(next));
  return enabled;
}

export function useIncognito(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => enabled
  );
}
