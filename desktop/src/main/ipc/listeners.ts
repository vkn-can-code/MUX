import { ipcMain } from "electron";

import * as ANILIST_CHANNELS from "./anilist/anilist-channels";
import { addAniListListeners } from "./anilist/anilist-listeners";
import * as APP_CHANNELS from "./app/app-channels";
import { addAppEventListeners } from "./app/app-listeners";
import * as DOWNLOAD_CHANNELS from "./download/download-channels";
import { addDownloadListeners } from "./download/download-listeners";
import * as EXTERNAL_CHANNELS from "./external/external-channels";
import { addExternalEventListeners } from "./external/external-listeners";
import * as MAL_CHANNELS from "./mal/mal-channels";
import { addMalListeners } from "./mal/mal-listeners";
import * as NOTIFICATIONS_CHANNELS from "./notifications/notifications-channels";
import { addNotificationsListeners } from "./notifications/notifications-listeners";
import * as PRIVACY_CHANNELS from "./privacy/privacy-channels";
import { addPrivacyListeners } from "./privacy/privacy-listeners";
import * as PROFILES_CHANNELS from "./profiles/profiles-channels";
import { addProfilesListeners } from "./profiles/profiles-listeners";
import * as RECENTLY_WATCHED_CHANNELS from "./recently-watched/recently-watched-channels";
import { addRecentlyWatchedListeners } from "./recently-watched/recently-watched-listeners";
import * as SKIP_TIMES_CHANNELS from "./skip-times/skip-times-channels";
import { addSkipTimesListeners } from "./skip-times/skip-times-listeners";
import * as STREAM_PROVIDER_CHANNELS from "./stream-provider/stream-provider-channels";
import { addStreamProviderListeners } from "./stream-provider/stream-provider-listeners";
import * as THEME_CHANNELS from "./theme/theme-channels";
import { addThemeEventListeners } from "./theme/theme-listeners";
import * as UPSCALE_CHANNELS from "./upscale/upscale-channels";
import { addUpscaleListeners } from "./upscale/upscale-listeners";
import * as WINDOW_CHANNELS from "./window/window-channels";
import { addWindowEventListeners } from "./window/window-listeners";

export function registerListeners() {
  addThemeEventListeners();
  addPrivacyListeners();
  addStreamProviderListeners();
  addAniListListeners();
  addRecentlyWatchedListeners();
  addExternalEventListeners();
  addAppEventListeners();
  addWindowEventListeners();
  addDownloadListeners();
  addSkipTimesListeners();
  addNotificationsListeners();
  addProfilesListeners();
  addMalListeners();
  addUpscaleListeners();
}

export function unregisterListeners() {
  const allListeners = [
    ...Object.values(ANILIST_CHANNELS),
    ...Object.values(STREAM_PROVIDER_CHANNELS),
    ...Object.values(WINDOW_CHANNELS),
    ...Object.values(EXTERNAL_CHANNELS),
    ...Object.values(PRIVACY_CHANNELS),
    ...Object.values(RECENTLY_WATCHED_CHANNELS),
    ...Object.values(APP_CHANNELS),
    ...Object.values(THEME_CHANNELS),
    ...Object.values(DOWNLOAD_CHANNELS),
    ...Object.values(SKIP_TIMES_CHANNELS),
    ...Object.values(NOTIFICATIONS_CHANNELS),
    ...Object.values(PROFILES_CHANNELS),
    ...Object.values(MAL_CHANNELS),
    ...Object.values(UPSCALE_CHANNELS),
  ];

  allListeners.forEach((channel: string) => {
    ipcMain.removeHandler(channel);
    ipcMain.removeAllListeners(channel);
  });
}
