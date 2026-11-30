import { contextBridge, ipcRenderer } from "electron";

import type {
  AppNotification,
  FollowedShow,
  NotificationSettings,
} from "@/shared/notification-types";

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

export function exposeNotificationsContext() {
  contextBridge.exposeInMainWorld("notifications", {
    list: () => ipcRenderer.invoke(NOTIFICATIONS_LIST_CHANNEL) as Promise<AppNotification[]>,
    markRead: (ids?: string[]) =>
      ipcRenderer.invoke(NOTIFICATIONS_MARK_READ_CHANNEL, ids) as Promise<AppNotification[]>,
    clear: () => ipcRenderer.invoke(NOTIFICATIONS_CLEAR_CHANNEL) as Promise<AppNotification[]>,
    follows: () => ipcRenderer.invoke(NOTIFICATIONS_FOLLOWS_CHANNEL) as Promise<FollowedShow[]>,
    follow: (show: Omit<FollowedShow, "followedAt">) =>
      ipcRenderer.invoke(NOTIFICATIONS_FOLLOW_CHANNEL, show) as Promise<FollowedShow[]>,
    unfollow: (anilistId: number) =>
      ipcRenderer.invoke(NOTIFICATIONS_UNFOLLOW_CHANNEL, anilistId) as Promise<FollowedShow[]>,
    getSettings: () =>
      ipcRenderer.invoke(NOTIFICATIONS_GET_SETTINGS_CHANNEL) as Promise<NotificationSettings>,
    setSettings: (patch: Partial<NotificationSettings>) =>
      ipcRenderer.invoke(
        NOTIFICATIONS_SET_SETTINGS_CHANNEL,
        patch
      ) as Promise<NotificationSettings>,
    checkNow: () => ipcRenderer.invoke(NOTIFICATIONS_CHECK_NOW_CHANNEL) as Promise<void>,
    /** Called when notifications or follows change. Returns an unsubscribe function. */
    onChange: (callback: () => void) => {
      const handler = () => callback();
      ipcRenderer.on("notifications:changed", handler);
      return () => ipcRenderer.removeListener("notifications:changed", handler);
    },
    /** Called when the user clicks a desktop notification. */
    onOpenCenter: (callback: () => void) => {
      const handler = () => callback();
      ipcRenderer.on("notifications:open-center", handler);
      return () => ipcRenderer.removeListener("notifications:open-center", handler);
    },
  });
}
