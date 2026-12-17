import { BrowserWindow, app, safeStorage, shell } from "electron";

import { profileKey } from "@/main/profile-store";
import { KEYCHAIN_FREE, isLocallySealed, openLocally, sealLocally } from "@/main/secret-store";
import { appStore } from "@/main/store";
import type { AniListIntegrationStatus } from "@/shared/types";

import { clearAniListViewerIdCache } from "./anilist-authed-api";
import { ANILIST_STATUS_CHANGED_CHANNEL } from "./anilist-channels";
import { lookupAniListViewer } from "./anilist-user";

const PROD_PROTOCOL = "openanime";
const DEV_PROTOCOL = "openanime-dev";
const PROD_CLIENT_ID = "38904";
const DEV_CLIENT_ID = "38906";

export const APP_PROTOCOL = app.isPackaged ? PROD_PROTOCOL : DEV_PROTOCOL;
/** Must match a redirect URI configured for this client in the AniList API app settings. */
export const ANILIST_OAUTH_REDIRECT_URI = `${APP_PROTOCOL}://auth/anilist/callback`;

/** AniList-hosted pin page; set this as Redirect URL in client settings to use manual token entry. */
export const ANILIST_PIN_REDIRECT_URI = "https://anilist.co/api/v2/oauth/pin";

const CLIENT_ID = app.isPackaged ? PROD_CLIENT_ID : DEV_CLIENT_ID;
const ANILIST_ACCESS_TOKEN_STORE_KEY = "anilist.accessToken";
/** The account's name, kept so MUX can show it while AniList can't be reached. */
const ANILIST_VIEWER_NAME_STORE_KEY = "anilist.viewerName";
/** How long a successful token check counts, so every page doesn't ask AniList again. */
const STATUS_CHECK_TTL_MS = 10 * 60 * 1000;
/** When each profile's token last checked out (keyed by the profile's token key). */
const tokenVerifiedAt = new Map<string, number>();
/** Checks in progress, so pages opening together share one request. */
const statusChecks = new Map<string, Promise<AniListIntegrationStatus>>();

function storedViewerName(): string | null {
  const value = appStore.get(profileKey(ANILIST_VIEWER_NAME_STORE_KEY));
  return typeof value === "string" && value.length > 0 ? value : null;
}

function rememberViewer(name: string): void {
  appStore.set(profileKey(ANILIST_VIEWER_NAME_STORE_KEY), name);
  tokenVerifiedAt.set(profileKey(ANILIST_ACCESS_TOKEN_STORE_KEY), Date.now());
}

/** Tells every window to read the AniList status again. */
function announceStatusChange(): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(ANILIST_STATUS_CHANGED_CHANNEL);
  }
}

export function parseAccessTokenFromUrl(url: string): string | null {
  try {
    const parsed = new URL(url);
    const fromSearch = parsed.searchParams.get("access_token");
    if (fromSearch) {
      return fromSearch;
    }
    const hash = parsed.hash.startsWith("#") ? parsed.hash.slice(1) : parsed.hash;
    if (hash) {
      const hashParams = new URLSearchParams(hash);
      const fromHash = hashParams.get("access_token");
      if (fromHash) {
        return fromHash;
      }
    }
  } catch {
    // ignore
  }
  const match = url.match(/[#&?]access_token=([^&]+)/);
  return match?.[1] ? decodeURIComponent(match[1]) : null;
}

export function getStoredAniListAccessToken(): string | null {
  const value = appStore.get(profileKey(ANILIST_ACCESS_TOKEN_STORE_KEY));
  const stored = typeof value === "string" ? value : undefined;
  if (stored && stored.length > 0) {
    try {
      if (isLocallySealed(stored)) return openLocally(stored);
      const token = safeStorage.isEncryptionAvailable()
        ? safeStorage.decryptString(Buffer.from(stored, "base64"))
        : stored;
      // Saved before 1.2.1 through the Keychain: move it off the Keychain (Mac).
      if (KEYCHAIN_FREE && token) saveAniListAccessToken(token);
      return token;
    } catch {
      return null;
    }
  }
  return null;
}

export function saveAniListAccessToken(token: string): void {
  const payload = KEYCHAIN_FREE
    ? sealLocally(token)
    : safeStorage.isEncryptionAvailable()
      ? safeStorage.encryptString(token).toString("base64")
      : token;
  appStore.set(profileKey(ANILIST_ACCESS_TOKEN_STORE_KEY), payload);
}

export function clearAniListAccessToken(): void {
  appStore.delete(profileKey(ANILIST_ACCESS_TOKEN_STORE_KEY));
  appStore.delete(profileKey(ANILIST_VIEWER_NAME_STORE_KEY));
  tokenVerifiedAt.delete(profileKey(ANILIST_ACCESS_TOKEN_STORE_KEY));
  clearAniListViewerIdCache();
  announceStatusChange();
}

function buildAuthorizeUrl(): string {
  const u = new URL("https://anilist.co/api/v2/oauth/authorize");
  u.searchParams.set("client_id", CLIENT_ID);
  u.searchParams.set("response_type", "token");
  u.searchParams.set("redirect_uri", ANILIST_OAUTH_REDIRECT_URI);
  return u.toString();
}

function buildPinAuthorizeUrl(): string {
  const u = new URL("https://anilist.co/api/v2/oauth/authorize");
  u.searchParams.set("client_id", CLIENT_ID);
  u.searchParams.set("response_type", "token");
  return u.toString();
}

export async function openAniListPinAuthInBrowser(): Promise<void> {
  await shell.openExternal(buildPinAuthorizeUrl());
}

function isAniListCallbackUrl(url: string): boolean {
  return url.startsWith(`${ANILIST_OAUTH_REDIRECT_URI}?`) || url === ANILIST_OAUTH_REDIRECT_URI;
}

let pendingResolver: ((token: string) => void) | null = null;
let pendingRejecter: ((error: Error) => void) | null = null;
let pendingTimeout: NodeJS.Timeout | null = null;

function clearPendingAuthState() {
  pendingResolver = null;
  pendingRejecter = null;
  if (pendingTimeout) {
    clearTimeout(pendingTimeout);
    pendingTimeout = null;
  }
}

export function completeAniListOAuthFromDeepLink(url: string) {
  if (!isAniListCallbackUrl(url) || !pendingResolver) {
    return;
  }
  const token = parseAccessTokenFromUrl(url);
  if (!token) {
    pendingRejecter?.(new Error("AniList callback did not include an access token."));
    clearPendingAuthState();
    return;
  }
  pendingResolver(token);
  clearPendingAuthState();
}

export async function beginAniListOAuth(): Promise<string> {
  if (pendingResolver) {
    throw new Error("AniList sign-in is already in progress.");
  }

  const authorizeUrl = buildAuthorizeUrl();
  await shell.openExternal(authorizeUrl);

  return new Promise((resolve, reject) => {
    pendingResolver = resolve;
    pendingRejecter = reject;
    pendingTimeout = setTimeout(
      () => {
        pendingRejecter?.(new Error("AniList sign-in timed out."));
        clearPendingAuthState();
      },
      2 * 60 * 1000
    );
  });
}

export type AniListAuthActionResult = { ok: true } | { ok: false; error: string };

export async function connectAniListAccount(): Promise<AniListAuthActionResult> {
  try {
    const token = await beginAniListOAuth();
    saveAniListAccessToken(token);
    // Best effort: show the account name right away. If AniList is slow, the
    // next status check fills it in.
    const viewer = await lookupAniListViewer(token);
    if (viewer.kind === "ok") rememberViewer(viewer.name);
    announceStatusChange();
    return { ok: true };
  } catch (e) {
    const message = e instanceof Error ? e.message : "AniList sign-in failed.";
    return { ok: false, error: message };
  }
}

export async function submitAniListManualToken(
  rawToken: unknown
): Promise<AniListAuthActionResult> {
  const token = typeof rawToken === "string" ? rawToken.trim() : "";
  if (!token) {
    return { ok: false, error: "Paste an access token from the AniList pin page." };
  }
  const viewer = await lookupAniListViewer(token);
  if (viewer.kind !== "ok") {
    return {
      ok: false,
      error:
        viewer.kind === "invalid-token"
          ? "That token is invalid or expired."
          : "Couldn't reach AniList to check the token. Check your connection and try again.",
    };
  }
  saveAniListAccessToken(token);
  rememberViewer(viewer.name);
  announceStatusChange();
  return { ok: true };
}

export function getAniListIntegrationStatus(): Promise<AniListIntegrationStatus> {
  const key = profileKey(ANILIST_ACCESS_TOKEN_STORE_KEY);
  const running = statusChecks.get(key);
  if (running !== undefined) return running;
  const check = checkAniListStatus().finally(() => statusChecks.delete(key));
  statusChecks.set(key, check);
  return check;
}

async function checkAniListStatus(): Promise<AniListIntegrationStatus> {
  const token = getStoredAniListAccessToken();
  if (!token) {
    return { connected: false };
  }
  const knownName = storedViewerName();
  const verifiedAt = tokenVerifiedAt.get(profileKey(ANILIST_ACCESS_TOKEN_STORE_KEY)) ?? 0;
  if (knownName && Date.now() - verifiedAt < STATUS_CHECK_TTL_MS) {
    return { connected: true, username: knownName };
  }
  const viewer = await lookupAniListViewer(token);
  if (viewer.kind === "ok") {
    rememberViewer(viewer.name);
    return { connected: true, username: viewer.name };
  }
  if (viewer.kind === "invalid-token") {
    // AniList itself rejected the token (revoked or expired): only now sign out.
    clearAniListAccessToken();
    return { connected: false };
  }
  // Offline, AniList down or rate limited: the account is still connected.
  return { connected: true, username: knownName ?? "AniList" };
}
