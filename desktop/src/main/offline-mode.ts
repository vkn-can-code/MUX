import { BrowserWindow } from "electron";

import { startNewEpisodeAlerts, stopNewEpisodeAlerts } from "@/main/new-episode-alerts";
import { appStore } from "@/main/store";
import { startUpdater, stopUpdater } from "@/main/updater";

/**
 * Offline mode / battery saver: stops every background network job (update checks,
 * new-episode alerts). The window switches to the downloads library and turns off
 * animations; see the renderer's offline shell.
 */

const KEY = "offlineMode.enabled";
export const OFFLINE_MODE_EVENT = "offline-mode:changed";

export function isOfflineMode(): boolean {
  return (appStore.get(KEY) as boolean | undefined) ?? false;
}

/** Starts background network jobs unless offline mode is on. Call once at startup. */
export function startBackgroundJobs(): void {
  if (isOfflineMode()) return;
  startUpdater();
  startNewEpisodeAlerts();
}

export function setOfflineMode(enabled: boolean): boolean {
  appStore.set(KEY, enabled);
  if (enabled) {
    stopUpdater();
    stopNewEpisodeAlerts();
  } else {
    startUpdater();
    startNewEpisodeAlerts();
  }
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(OFFLINE_MODE_EVENT, enabled);
  }
  return enabled;
}
