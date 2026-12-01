import { app } from "electron";
import { existsSync } from "node:fs";
import path from "node:path";

import { appStore } from "@/main/store";

/**
 * macOS Keychain explainer.
 *
 * Chromium keeps MUX's encryption key (cookies, the AniList login) in the Keychain
 * as "MUX Safe Storage". macOS only lets the app that created it read it silently,
 * recognising it by code signature. MUX is only ad-hoc signed, so every update has
 * a new identity and macOS asks once for the login password.
 *
 * We can't see that system dialog, but we know when it's likely: the first launch
 * of a new version, for someone whose key already exists. Then the window shows
 * an explainer next to it. Fresh installs create the key silently: no notice.
 */

const LAST_VERSION_KEY = "app.lastLaunchedVersion";
const HIDE_KEY = "keychainNotice.hidden";

let shouldShow = false;

/** Call on app ready, before any window: Chromium creates its files when a window loads. */
export function initKeychainNotice(): void {
  if (process.platform !== "darwin") return;
  const current = app.getVersion();
  const last = appStore.get(LAST_VERSION_KEY) as string | undefined;
  appStore.set(LAST_VERSION_KEY, current);
  if (last === current || appStore.get(HIDE_KEY) === true) return;

  // The key exists if Chromium already saved cookies or we stored an AniList login.
  const userData = app.getPath("userData");
  const keyExists =
    existsSync(path.join(userData, "Cookies")) ||
    existsSync(path.join(userData, "Network", "Cookies")) ||
    appStore.get("anilist.accessToken") != null;
  shouldShow = keyExists;
}

/** Whether the window should show the explainer this launch (asked once). */
export function takeKeychainNotice(): boolean {
  const value = shouldShow;
  shouldShow = false;
  return value;
}

export function hideKeychainNoticeForever(): void {
  appStore.set(HIDE_KEY, true);
}
