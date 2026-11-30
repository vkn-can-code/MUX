import { ipcMain } from "electron";

import {
  checkForNewEpisodes,
  clearNotifications,
  followShow,
  getFollows,
  getNotificationSettings,
  getNotifications,
  markNotificationsRead,
  setNotificationSettings,
  unfollowShow,
} from "@/main/new-episode-alerts";
import type { FollowedShow, NotificationSettings } from "@/shared/notification-types";

import {
  NOTIFICATIONS_CHECK_NOW_CHANNEL,
  NOTIFICATIONS_CLEAR_CHANNEL,
  NOTIFICATIONS_FOLLOWS_CHANNEL,
  NOTIFICATIONS_FOLLOW_CHANNEL,
  NOTIFICATIONS_GET_SETTINGS_CHANNEL,
  NOTIFICATIONS_LIST_CHANNEL,
  NOTIFICATIONS_MARK_READ_CHANNEL,
  NOTIFICATIONS_SET_SETTINGS_CHANNEL,
  NOTIFICATIONS_UNFOLLOW_CHANNEL,
} from "./notifications-channels";

function isFollowInput(x: unknown): x is Omit<FollowedShow, "followedAt"> {
  if (!x || typeof x !== "object") return false;
  const f = x as Record<string, unknown>;
  return (
    typeof f.anilistId === "number" &&
    typeof f.title === "string" &&
    typeof f.providerId === "string" &&
    (f.coverUrl === null || typeof f.coverUrl === "string")
  );
}

export function addNotificationsListeners() {
  ipcMain.handle(NOTIFICATIONS_LIST_CHANNEL, () => getNotifications());
  ipcMain.handle(NOTIFICATIONS_MARK_READ_CHANNEL, (_e, ids?: unknown) =>
    markNotificationsRead(
      Array.isArray(ids) ? ids.filter((i): i is string => typeof i === "string") : undefined
    )
  );
  ipcMain.handle(NOTIFICATIONS_CLEAR_CHANNEL, () => clearNotifications());
  ipcMain.handle(NOTIFICATIONS_FOLLOWS_CHANNEL, () => getFollows());
  ipcMain.handle(NOTIFICATIONS_FOLLOW_CHANNEL, (_e, show: unknown) =>
    isFollowInput(show) ? followShow(show) : getFollows()
  );
  ipcMain.handle(NOTIFICATIONS_UNFOLLOW_CHANNEL, (_e, anilistId: unknown) =>
    typeof anilistId === "number" ? unfollowShow(anilistId) : getFollows()
  );
  ipcMain.handle(NOTIFICATIONS_GET_SETTINGS_CHANNEL, () => getNotificationSettings());
  ipcMain.handle(NOTIFICATIONS_SET_SETTINGS_CHANNEL, (_e, patch: unknown) => {
    const p = (patch && typeof patch === "object" ? patch : {}) as Partial<NotificationSettings>;
    return setNotificationSettings({
      ...(typeof p.desktop === "boolean" ? { desktop: p.desktop } : {}),
      ...(typeof p.anilistWatching === "boolean" ? { anilistWatching: p.anilistWatching } : {}),
    });
  });
  ipcMain.handle(NOTIFICATIONS_CHECK_NOW_CHANNEL, () => checkForNewEpisodes());
}
