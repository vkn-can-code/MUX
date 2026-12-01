import { contextBridge, ipcRenderer } from "electron";

import { AppUpdateCheckResult, UpdaterState } from "@/shared/app-update-types";
import type { GithubIssuesListResult } from "@/shared/github-issues-types";
import type { AppProcessMetric } from "@/shared/types";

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

export function exposeAppContext() {
  contextBridge.exposeInMainWorld("app", {
    version: () => ipcRenderer.invoke(APP_VERSION_CHANNEL) as Promise<string>,
    os: () => ipcRenderer.invoke(APP_OS_CHANNEL) as Promise<string>,
    checkForUpdate: () =>
      ipcRenderer.invoke(APP_CHECK_FOR_UPDATE_CHANNEL) as Promise<AppUpdateCheckResult>,
    openLogsDirectory: () =>
      ipcRenderer.invoke(APP_OPEN_LOGS_DIRECTORY_CHANNEL) as Promise<void>,
    listGithubIssues: () =>
      ipcRenderer.invoke(APP_LIST_GITHUB_ISSUES_CHANNEL) as Promise<GithubIssuesListResult>,
    listPinnedGithubIssues: () =>
      ipcRenderer.invoke(APP_LIST_PINNED_GITHUB_ISSUES_CHANNEL) as Promise<GithubIssuesListResult>,
    getNewEpisodeAlerts: () =>
      ipcRenderer.invoke(APP_GET_NEW_EPISODE_ALERTS_CHANNEL) as Promise<boolean>,
    keychainNotice: {
      take: () => ipcRenderer.invoke(KEYCHAIN_NOTICE_TAKE_CHANNEL) as Promise<boolean>,
      hideForever: () => ipcRenderer.invoke(KEYCHAIN_NOTICE_HIDE_CHANNEL) as Promise<void>,
    },
    offlineMode: {
      get: () => ipcRenderer.invoke(OFFLINE_MODE_GET_CHANNEL) as Promise<boolean>,
      set: (enabled: boolean) =>
        ipcRenderer.invoke(OFFLINE_MODE_SET_CHANNEL, enabled) as Promise<boolean>,
      onChange: (callback: (enabled: boolean) => void) => {
        const handler = (_event: unknown, enabled: boolean) => callback(enabled);
        ipcRenderer.on("offline-mode:changed", handler);
        return () => ipcRenderer.removeListener("offline-mode:changed", handler);
      },
    },
    updater: {
      getState: () => ipcRenderer.invoke(UPDATER_GET_STATE_CHANNEL) as Promise<UpdaterState>,
      check: () => ipcRenderer.invoke(UPDATER_CHECK_CHANNEL) as Promise<UpdaterState>,
      download: () => ipcRenderer.invoke(UPDATER_DOWNLOAD_CHANNEL) as Promise<UpdaterState>,
      install: () => ipcRenderer.invoke(UPDATER_INSTALL_CHANNEL) as Promise<void>,
      onState: (callback: (state: UpdaterState) => void) => {
        const handler = (_event: unknown, next: UpdaterState) => callback(next);
        ipcRenderer.on("updater:state", handler);
        return () => ipcRenderer.removeListener("updater:state", handler);
      },
    },
    getProcessMetrics: () =>
      ipcRenderer.invoke(APP_PROCESS_METRICS_CHANNEL) as Promise<AppProcessMetric[]>,
    setNewEpisodeAlerts: (enabled: boolean) =>
      ipcRenderer.invoke(APP_SET_NEW_EPISODE_ALERTS_CHANNEL, enabled) as Promise<boolean>,
  });
}
