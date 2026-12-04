import { ipcMain } from "electron";

import type {
  DownloadSettings,
  DownloadShowLink,
  StartDownloadParams,
  WatchedEpisodeRef,
} from "@/shared/download-types";

import {
  DOWNLOAD_CANCEL_CHANNEL,
  DOWNLOAD_CLEAR_CHANNEL,
  DOWNLOAD_DELETE_FILES_CHANNEL,
  DOWNLOAD_GET_ALL_CHANNEL,
  DOWNLOAD_GET_SETTINGS_CHANNEL,
  DOWNLOAD_LINK_SHOW_CHANNEL,
  DOWNLOAD_MARK_WATCHED_CHANNEL,
  DOWNLOAD_OPEN_FILE_CHANNEL,
  DOWNLOAD_OPEN_FOLDER_CHANNEL,
  DOWNLOAD_SELECT_DIRECTORY_CHANNEL,
  DOWNLOAD_SET_SETTINGS_CHANNEL,
  DOWNLOAD_START_CHANNEL,
  DOWNLOAD_STORAGE_USAGE_CHANNEL,
} from "./download-channels";
import { downloadManager } from "./download-manager";

export function addDownloadListeners() {
  ipcMain.handle(DOWNLOAD_START_CHANNEL, (_event, params: StartDownloadParams) => {
    return downloadManager.startDownload(params);
  });

  ipcMain.handle(DOWNLOAD_CANCEL_CHANNEL, (_event, id: string) => {
    return downloadManager.cancelDownload(id);
  });

  ipcMain.handle(DOWNLOAD_GET_ALL_CHANNEL, () => {
    return downloadManager.getAll();
  });

  ipcMain.handle(DOWNLOAD_CLEAR_CHANNEL, (_event, ids?: string[]) => {
    downloadManager.clearDownloads(ids);
    return true;
  });

  ipcMain.handle(DOWNLOAD_OPEN_FOLDER_CHANNEL, (_event, savePath?: string) => {
    return downloadManager.openDownloadFolder(savePath);
  });

  ipcMain.handle(DOWNLOAD_OPEN_FILE_CHANNEL, (_event, savePath: string) => {
    return downloadManager.openDownloadFile(savePath);
  });

  ipcMain.handle(DOWNLOAD_GET_SETTINGS_CHANNEL, () => {
    return downloadManager.getSettings();
  });

  ipcMain.handle(DOWNLOAD_SET_SETTINGS_CHANNEL, (_event, settings: Partial<DownloadSettings>) => {
    return downloadManager.setSettings(settings);
  });

  ipcMain.handle(DOWNLOAD_SELECT_DIRECTORY_CHANNEL, () => {
    return downloadManager.selectDirectory();
  });

  ipcMain.handle(DOWNLOAD_MARK_WATCHED_CHANNEL, (_event, ref: WatchedEpisodeRef) => {
    downloadManager.markWatched(ref);
  });

  ipcMain.handle(DOWNLOAD_LINK_SHOW_CHANNEL, (_event, showTitle: unknown, link: unknown) =>
    downloadManager.linkShow(showTitle as string, link as DownloadShowLink)
  );

  ipcMain.handle(DOWNLOAD_STORAGE_USAGE_CHANNEL, () => downloadManager.getStorageUsage());

  ipcMain.handle(DOWNLOAD_DELETE_FILES_CHANNEL, (_event, ids: string[]) =>
    downloadManager.deleteFiles(ids)
  );
}
