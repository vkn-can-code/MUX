import { app, BrowserWindow, ipcMain } from "electron";
import { platform as nodePlatform } from "node:os";

import { hideKeychainNoticeForever, takeKeychainNotice } from "@/main/keychain-notice";
import { openLogsDirectory } from "@/main/logger";
import { isOfflineMode, setOfflineMode } from "@/main/offline-mode";
import {
  checkForUpdates,
  downloadUpdate,
  getUpdaterState,
  installUpdate,
} from "@/main/updater";
import {
  getNewEpisodeAlertsEnabled,
  setNewEpisodeAlertsEnabled,
} from "@/main/new-episode-alerts";

import {
  APP_CHECK_FOR_UPDATE_CHANNEL,
  APP_GET_NEW_EPISODE_ALERTS_CHANNEL,
  APP_LIST_GITHUB_ISSUES_CHANNEL,
  APP_LIST_PINNED_GITHUB_ISSUES_CHANNEL,
  APP_OPEN_LOGS_DIRECTORY_CHANNEL,
  APP_OS_CHANNEL,
  APP_PROCESS_METRICS_CHANNEL,
  APP_SET_NEW_EPISODE_ALERTS_CHANNEL,
  KEYCHAIN_NOTICE_HIDE_CHANNEL,
  KEYCHAIN_NOTICE_TAKE_CHANNEL,
  OFFLINE_MODE_GET_CHANNEL,
  OFFLINE_MODE_SET_CHANNEL,
  UPDATER_CHECK_CHANNEL,
  UPDATER_DOWNLOAD_CHANNEL,
  UPDATER_GET_STATE_CHANNEL,
  UPDATER_INSTALL_CHANNEL,
  APP_VERSION_CHANNEL,
} from "./app-channels";
import { checkGitHubReleaseVsCurrent } from "./check-for-update";
import { listGitHubIssues } from "./list-github-issues";
import {
  listPinnedGitHubIssues,
  prefetchPinnedGitHubIssues,
} from "./list-pinned-github-issues";

export function addAppEventListeners() {
  ipcMain.handle(APP_VERSION_CHANNEL, () => app.getVersion());
  ipcMain.handle(APP_OS_CHANNEL, () => nodePlatform());
  ipcMain.handle(APP_CHECK_FOR_UPDATE_CHANNEL, () => checkGitHubReleaseVsCurrent());
  ipcMain.handle(APP_OPEN_LOGS_DIRECTORY_CHANNEL, () => openLogsDirectory());
  ipcMain.handle(APP_LIST_GITHUB_ISSUES_CHANNEL, () => listGitHubIssues());
  ipcMain.handle(APP_LIST_PINNED_GITHUB_ISSUES_CHANNEL, () => listPinnedGitHubIssues());
  ipcMain.handle(APP_GET_NEW_EPISODE_ALERTS_CHANNEL, () => getNewEpisodeAlertsEnabled());
  ipcMain.handle(APP_SET_NEW_EPISODE_ALERTS_CHANNEL, (_event, enabled: unknown) =>
    setNewEpisodeAlertsEnabled(enabled === true)
  );
  ipcMain.handle(APP_PROCESS_METRICS_CHANNEL, () => {
    // Label renderers: the app UI, hidden provider windows (Cloudflare sessions), DevTools.
    const roles = new Map<number, string>();
    for (const win of BrowserWindow.getAllWindows()) {
      if (win.isDestroyed()) continue;
      const pid = win.webContents.getOSProcessId();
      roles.set(pid, win.isVisible() ? "App window" : "Hidden provider window");
      const devtools = win.webContents.devToolsWebContents;
      if (devtools && !devtools.isDestroyed()) roles.set(devtools.getOSProcessId(), "DevTools");
    }
    return app.getAppMetrics().map((m) => ({
      pid: m.pid,
      type: m.type,
      label:
        roles.get(m.pid) ??
        (m.type === "Browser"
          ? "Main process"
          : m.type === "GPU"
            ? "Graphics (GPU)"
            : m.type === "Utility"
              ? (m.name ?? "Utility")
              : m.type),
      // workingSetSize is reported in KB.
      memoryMb: Math.round(m.memory.workingSetSize / 1024),
      cpuPercent: Math.round(m.cpu.percentCPUUsage * 10) / 10,
    }));
  });
  ipcMain.handle(KEYCHAIN_NOTICE_TAKE_CHANNEL, () => takeKeychainNotice());
  ipcMain.handle(KEYCHAIN_NOTICE_HIDE_CHANNEL, () => hideKeychainNoticeForever());
  ipcMain.handle(OFFLINE_MODE_GET_CHANNEL, () => isOfflineMode());
  ipcMain.handle(OFFLINE_MODE_SET_CHANNEL, (_e, enabled: unknown) => setOfflineMode(enabled === true));
  ipcMain.handle(UPDATER_GET_STATE_CHANNEL, () => getUpdaterState());
  ipcMain.handle(UPDATER_CHECK_CHANNEL, () => checkForUpdates());
  ipcMain.handle(UPDATER_DOWNLOAD_CHANNEL, () => downloadUpdate());
  ipcMain.handle(UPDATER_INSTALL_CHANNEL, () => installUpdate());
  prefetchPinnedGitHubIssues();
}
