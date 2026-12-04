import { app, dialog } from "electron";
import { existsSync } from "node:fs";
import path from "node:path";

import { lt, valid } from "semver";

import { appStore } from "@/main/store";

/**
 * macOS Keychain explainer.
 *
 * Chromium keeps MUX's encryption key (cookies, the AniList login) in the Keychain
 * as "MUX Safe Storage". macOS only lets the app that created it read it silently,
 * recognising it by code signature. Up to 1.1.1 MUX was ad-hoc signed, so every
 * update had a new identity and macOS asked again. From 1.1.2 releases are signed
 * with MUX's own certificate, a fixed identity, so after one more "Always Allow"
 * macOS keeps the answer across updates.
 *
 * The system prompt appears as soon as anything reads that key, which can be before
 * the window has loaded. So the explainer is a native dialog shown on app ready,
 * before any window or session exists: the user reads it first, and macOS asks after.
 * Shown on the first launch of a new version, only when the key already exists
 * (fresh installs create it silently).
 */

const LAST_VERSION_KEY = "app.lastLaunchedVersion";
const HIDE_KEY = "keychainNotice.hidden";
/** First version signed with the current identity. Bump if the certificate changes. */
const SIGNING_IDENTITY_SINCE = "1.1.2";

function keychainKeyExists(): boolean {
  const userData = app.getPath("userData");
  return (
    existsSync(path.join(userData, "Cookies")) ||
    existsSync(path.join(userData, "Network", "Cookies")) ||
    appStore.get("anilist.accessToken") != null
  );
}

/** Call first on app ready and await it, before creating windows or touching sessions. */
export async function showKeychainNoticeIfNeeded(): Promise<void> {
  if (process.platform !== "darwin" || !app.isPackaged) return;
  const current = app.getVersion();
  const last = appStore.get(LAST_VERSION_KEY) as string | undefined;
  if (last === current) return;
  // Same signing identity as the version that ran before: macOS won't ask.
  if (last && valid(last) && !lt(last, SIGNING_IDENTITY_SINCE)) {
    appStore.set(LAST_VERSION_KEY, current);
    return;
  }
  if (appStore.get(HIDE_KEY) === true || !keychainKeyExists()) {
    appStore.set(LAST_VERSION_KEY, current);
    return;
  }

  const { checkboxChecked } = await dialog.showMessageBox({
    type: "info",
    message: "macOS will ask for your password next. It's safe.",
    detail:
      'MUX keeps its encryption key in your Keychain as "MUX Safe Storage". It protects your ' +
      "AniList login and saved sessions on this Mac, and never leaves your computer.\n\n" +
      "MUX now signs its releases with its own certificate, so this is the last time macOS " +
      'asks after an update. The prompt may say "Openanime", MUX\'s internal name.\n\n' +
      "Enter your Mac login password and click Always Allow.",
    buttons: ["Continue"],
    defaultId: 0,
    checkboxLabel: "Don't show this again",
  });
  // Recorded only once the user has seen it, so a launch that never got this far
  // doesn't use up the notice.
  appStore.set(LAST_VERSION_KEY, current);
  if (checkboxChecked) appStore.set(HIDE_KEY, true);
}
