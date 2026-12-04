import { BrowserWindow, app, ipcMain } from "electron";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { clearAniListViewerIdCache } from "@/main/ipc/anilist/anilist-authed-api";
import {
  DEFAULT_PROFILE_ID,
  PROFILE_COLORS,
  PROFILE_SCOPED_KEYS,
  getActiveProfileId,
  getProfilesState,
  historyFileName,
  listProfiles,
  profileKey,
  saveProfiles,
  setActiveProfileId,
} from "@/main/profile-store";
import { appStore } from "@/main/store";

import {
  PROFILES_CREATE_CHANNEL,
  PROFILES_GET_CHANNEL,
  PROFILES_REMOVE_CHANNEL,
  PROFILES_RENAME_CHANNEL,
  PROFILES_SWITCH_CHANNEL,
} from "./profiles-channels";

const MAX_PROFILES = 8;

function cleanName(name: unknown): string | null {
  if (typeof name !== "string") return null;
  const trimmed = name.trim().slice(0, 32);
  return trimmed || null;
}

function switchProfile(id: string): void {
  if (!listProfiles().some((p) => p.id === id) || id === getActiveProfileId()) return;
  setActiveProfileId(id);
  clearAniListViewerIdCache();
  // Reload so every page reads the new profile's history, follows and accounts.
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.reload();
  }
}

export function addProfilesListeners() {
  ipcMain.handle(PROFILES_GET_CHANNEL, () => getProfilesState());

  ipcMain.handle(PROFILES_CREATE_CHANNEL, (_event, name: unknown, color: unknown) => {
    const profiles = listProfiles();
    const clean = cleanName(name);
    if (!clean || profiles.length >= MAX_PROFILES) return getProfilesState();
    profiles.push({
      id: randomBytes(6).toString("hex"),
      name: clean,
      color:
        typeof color === "string" && PROFILE_COLORS.includes(color)
          ? color
          : (PROFILE_COLORS[profiles.length % PROFILE_COLORS.length] ?? "#7DE3FF"),
      createdAt: Date.now(),
    });
    saveProfiles(profiles);
    return getProfilesState();
  });

  ipcMain.handle(PROFILES_RENAME_CHANNEL, (_event, id: unknown, name: unknown) => {
    const clean = cleanName(name);
    if (!clean || typeof id !== "string") return getProfilesState();
    if (id === DEFAULT_PROFILE_ID) {
      appStore.set("profiles.defaultName", clean);
    } else {
      saveProfiles(listProfiles().map((p) => (p.id === id ? { ...p, name: clean } : p)));
    }
    return getProfilesState();
  });

  ipcMain.handle(PROFILES_REMOVE_CHANNEL, (_event, id: unknown) => {
    if (typeof id !== "string" || id === DEFAULT_PROFILE_ID) return getProfilesState();
    if (!listProfiles().some((p) => p.id === id)) return getProfilesState();
    // Remove the profile's data: its keys and its history file.
    for (const key of PROFILE_SCOPED_KEYS) appStore.delete(profileKey(key, id));
    try {
      fs.rmSync(path.join(app.getPath("userData"), historyFileName(id)), { force: true });
    } catch {
      // best-effort
    }
    saveProfiles(listProfiles().filter((p) => p.id !== id));
    if (getActiveProfileId() === id || appStore.get("profiles.active") === id) {
      setActiveProfileId(DEFAULT_PROFILE_ID);
      clearAniListViewerIdCache();
      for (const win of BrowserWindow.getAllWindows()) {
        if (!win.isDestroyed()) win.webContents.reload();
      }
    }
    return getProfilesState();
  });

  ipcMain.handle(PROFILES_SWITCH_CHANNEL, (_event, id: unknown) => {
    if (typeof id === "string") switchProfile(id);
  });
}
