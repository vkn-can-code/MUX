import { contextBridge, ipcRenderer } from "electron";

import type {
  DownloadItem,
  DownloadSettings,
  DownloadShowLink,
  DownloadStorageUsage,
  StartDownloadParams,
  WatchedEpisodeRef,
} from "@/shared/download-types";

import {
  DOWNLOAD_CANCEL_CHANNEL,
  DOWNLOAD_CLEAR_CHANNEL,
  DOWNLOAD_DELETE_FILES_CHANNEL,
  DOWNLOAD_GET_ALL_CHANNEL,
  DOWNLOAD_GET_SETTINGS_CHANNEL,
  DOWNLOAD_LIBRARY_CHANGED_EVENT,
  DOWNLOAD_LINK_SHOW_CHANNEL,
  DOWNLOAD_MARK_WATCHED_CHANNEL,
  DOWNLOAD_OPEN_FILE_CHANNEL,
  DOWNLOAD_OPEN_FOLDER_CHANNEL,
  DOWNLOAD_PROGRESS_EVENT_CHANNEL,
  DOWNLOAD_SELECT_DIRECTORY_CHANNEL,
  DOWNLOAD_SET_SETTINGS_CHANNEL,
  DOWNLOAD_START_CHANNEL,
  DOWNLOAD_STORAGE_USAGE_CHANNEL,
} from "./download-channels";

export function exposeDownloadContext() {
  contextBridge.exposeInMainWorld("download", {
    startDownload: (params: StartDownloadParams) =>
      ipcRenderer.invoke(DOWNLOAD_START_CHANNEL, params) as Promise<DownloadItem | null>,
    cancelDownload: (id: string) =>
      ipcRenderer.invoke(DOWNLOAD_CANCEL_CHANNEL, id) as Promise<boolean>,
    getDownloads: () => ipcRenderer.invoke(DOWNLOAD_GET_ALL_CHANNEL) as Promise<DownloadItem[]>,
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
    markWatched: (ref: WatchedEpisodeRef) =>
      ipcRenderer.invoke(DOWNLOAD_MARK_WATCHED_CHANNEL, ref) as Promise<void>,
    linkShow: (showTitle: string, link: DownloadShowLink) =>
      ipcRenderer.invoke(DOWNLOAD_LINK_SHOW_CHANNEL, showTitle, link) as Promise<number>,
    getStorageUsage: () =>
      ipcRenderer.invoke(DOWNLOAD_STORAGE_USAGE_CHANNEL) as Promise<DownloadStorageUsage>,
    deleteFiles: (ids: string[]) =>
      ipcRenderer.invoke(DOWNLOAD_DELETE_FILES_CHANNEL, ids) as Promise<number>,
    /** Files were deleted (auto-delete or the storage manager): refresh lists. */
    onLibraryChanged: (callback: () => void) => {
      const listener = () => callback();
      ipcRenderer.on(DOWNLOAD_LIBRARY_CHANGED_EVENT, listener);
      return () => {
        ipcRenderer.removeListener(DOWNLOAD_LIBRARY_CHANGED_EVENT, listener);
      };
    },
    onProgress: (callback: (item: DownloadItem) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, item: DownloadItem) => {
        callback(item);
      };
      ipcRenderer.on(DOWNLOAD_PROGRESS_EVENT_CHANNEL, listener);
      return () => {
        ipcRenderer.removeListener(DOWNLOAD_PROGRESS_EVENT_CHANNEL, listener);
      };
    },
  });
}
