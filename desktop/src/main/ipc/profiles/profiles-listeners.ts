import { BrowserWindow, app, ipcMain } from "electron";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { clearAniListViewerIdCache } from "@/main/ipc/anilist/anilist-authed-api";
import {
  DEFAULT_PROFILE_ID,
  PROFILE_COLORS,
  PROFILE_SCOPED_KEYS,
  checkPin,
  getActiveProfileId,
  getProfilesState,
  hasPin,
  historyFileName,
  isActiveKids,
  isActiveLocked,
  isUnlocked,
  isValidPin,
  listProfiles,
  markUnlocked,
  profileKey,
  saveProfiles,
  setActiveProfileId,
  setPinHash,
} from "@/main/profile-store";
import { appStore } from "@/main/store";
import type { ProfileActionResult } from "@/shared/profile-types";

import {
  PROFILES_CREATE_CHANNEL,
  PROFILES_GET_CHANNEL,
  PROFILES_REMOVE_CHANNEL,
  PROFILES_RENAME_CHANNEL,
  PROFILES_SET_KIDS_CHANNEL,
  PROFILES_SET_PIN_CHANNEL,
  PROFILES_SWITCH_CHANNEL,
  PROFILES_UNLOCK_CHANNEL,
} from "./profiles-channels";

const MAX_PROFILES = 8;

function cleanName(name: unknown): string | null {
  if (typeof name !== "string") return null;
  const trimmed = name.trim().slice(0, 32);
  return trimmed || null;
}

const DENIED: ProfileActionResult = { ok: false, reason: "denied" };

function pinResult(id: string, pin: unknown): ProfileActionResult {
  const check = checkPin(id, pin);
  if (check.ok) return { ok: true };
  return "retryAfterMs" in check && check.retryAfterMs
    ? { ok: false, reason: "wait", retryAfterMs: check.retryAfterMs }
    : { ok: false, reason: "pin" };
}

/** Changes to profiles (PINs, kids mode, deleting) only from an unlocked grown-up profile. */
function canManage(): boolean {
  return !isActiveLocked() && !isActiveKids();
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
    if (!canManage()) return getProfilesState();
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
    if (!clean || typeof id !== "string" || isActiveLocked()) return getProfilesState();
    // A kids profile can rename only itself.
    if (isActiveKids() && id !== getActiveProfileId()) return getProfilesState();
    if (id === DEFAULT_PROFILE_ID) {
      appStore.set("profiles.defaultName", clean);
    } else {
      saveProfiles(listProfiles().map((p) => (p.id === id ? { ...p, name: clean } : p)));
    }
    return getProfilesState();
  });

  ipcMain.handle(PROFILES_REMOVE_CHANNEL, (_event, id: unknown, pin: unknown) => {
    if (typeof id !== "string" || id === DEFAULT_PROFILE_ID || !canManage()) return DENIED;
    if (!listProfiles().some((p) => p.id === id)) return DENIED;
    const check = pinResult(id, pin);
    if (!check.ok) return check;
    setPinHash(id, null);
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
    return { ok: true } satisfies ProfileActionResult;
  });

  ipcMain.handle(PROFILES_SWITCH_CHANNEL, (_event, id: unknown, pin: unknown) => {
    if (typeof id !== "string" || !listProfiles().some((p) => p.id === id)) return DENIED;
    if (!isUnlocked(id)) {
      const check = pinResult(id, pin);
      if (!check.ok) return check;
      markUnlocked(id);
    }
    switchProfile(id);
    return { ok: true } satisfies ProfileActionResult;
  });

  ipcMain.handle(PROFILES_UNLOCK_CHANNEL, (event, pin: unknown) => {
    const id = getActiveProfileId();
    const check = pinResult(id, pin);
    if (!check.ok) return check;
    markUnlocked(id);
    BrowserWindow.fromWebContents(event.sender)?.webContents.reload();
    return { ok: true } satisfies ProfileActionResult;
  });

  ipcMain.handle(
    PROFILES_SET_PIN_CHANNEL,
    (_event, id: unknown, pin: unknown, currentPin: unknown): ProfileActionResult => {
      if (typeof id !== "string" || !listProfiles().some((p) => p.id === id)) return DENIED;
      if (!canManage() || (pin !== null && !isValidPin(pin))) return DENIED;
      if (hasPin(id)) {
        const check = pinResult(id, currentPin);
        if (!check.ok) return check;
      }
      setPinHash(id, pin as string | null);
      // Whoever just set it knows it: no prompt for the rest of this session.
      if (pin !== null) markUnlocked(id);
      return { ok: true };
    }
  );

  ipcMain.handle(
    PROFILES_SET_KIDS_CHANNEL,
    (_event, id: unknown, kids: unknown): ProfileActionResult => {
      if (typeof id !== "string" || id === DEFAULT_PROFILE_ID || typeof kids !== "boolean")
        return DENIED;
      if (!canManage()) return DENIED;
      saveProfiles(listProfiles().map((p) => (p.id === id ? { ...p, kids } : p)));
      return { ok: true };
    }
  );
}
