import { contextBridge, ipcRenderer } from "electron";

import type {
  DownloadItem,
  DownloadSettings,
  StartDownloadParams,
} from "@/shared/download-types";

import {
  DOWNLOAD_CANCEL_CHANNEL,
  DOWNLOAD_CLEAR_CHANNEL,
  DOWNLOAD_GET_ALL_CHANNEL,
  DOWNLOAD_GET_SETTINGS_CHANNEL,
  DOWNLOAD_OPEN_FILE_CHANNEL,
  DOWNLOAD_OPEN_FOLDER_CHANNEL,
  DOWNLOAD_PROGRESS_EVENT_CHANNEL,
  DOWNLOAD_SELECT_DIRECTORY_CHANNEL,
  DOWNLOAD_SET_SETTINGS_CHANNEL,
  DOWNLOAD_START_CHANNEL,
} from "./download-channels";

export function exposeDownloadContext() {
  contextBridge.exposeInMainWorld("download", {
    startDownload: (params: StartDownloadParams) =>
      ipcRenderer.invoke(DOWNLOAD_START_CHANNEL, params) as Promise<DownloadItem | null>,
    cancelDownload: (id: string) =>
      ipcRenderer.invoke(DOWNLOAD_CANCEL_CHANNEL, id) as Promise<boolean>,
    getDownloads: () =>
      ipcRenderer.invoke(DOWNLOAD_GET_ALL_CHANNEL) as Promise<DownloadItem[]>,
    clearDownloads: (ids?: string[]) =>
      ipcRenderer.invoke(DOWNLOAD_CLEAR_CHANNEL, ids) as Promise<void>,
    openDownloadFolder: (savePath?: string) =>
      ipcRenderer.invoke(DOWNLOAD_OPEN_FOLDER_CHANNEL, savePath) as Promise<void>,
    openDownloadFile: (savePath: string) =>
      ipcRenderer.invoke(DOWNLOAD_OPEN_FILE_CHANNEL, savePath) as Promise<boolean>,
    getSettings: () =>
      ipcRenderer.invoke(DOWNLOAD_GET_SETTINGS_CHANNEL) as Promise<DownloadSettings>,
    setSettings: (settings: Partial<DownloadSettings>) =>
      ipcRenderer.invoke(DOWNLOAD_SET_SETTINGS_CHANNEL, settings) as Promise<DownloadSettings>,
    selectDirectory: () =>
      ipcRenderer.invoke(DOWNLOAD_SELECT_DIRECTORY_CHANNEL) as Promise<string | null>,
    onProgress: (callback: (item: DownloadItem) => void) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        item: DownloadItem
      ) => {
        callback(item);
      };
      ipcRenderer.on(DOWNLOAD_PROGRESS_EVENT_CHANNEL, listener);
      return () => {
        ipcRenderer.removeListener(DOWNLOAD_PROGRESS_EVENT_CHANNEL, listener);
      };
    },
  });
}
