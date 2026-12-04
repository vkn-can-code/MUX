import { safeStorage, shell } from "electron";
import { randomBytes } from "node:crypto";
import { type Server, createServer } from "node:http";

import { postAniListGraphql } from "@/main/ipc/anilist/anilist-api";
import { log } from "@/main/logger";
import { profileKey } from "@/main/profile-store";
import { KEYCHAIN_FREE, isLocallySealed, openLocally, sealLocally } from "@/main/secret-store";
import { appStore } from "@/main/store";
import type { MalStatus, MalSyncInput } from "@/shared/mal-types";

/**
 * MyAnimeList sync (OAuth 2 with PKCE, no client secret).
 *
 * MAL_CLIENT_ID comes from the MUX app registered at
 * https://myanimelist.net/apiconfig (App Type "other", redirect URL below).
 * While it's empty the feature is hidden.
 */
export const MAL_CLIENT_ID = "";
const REDIRECT_PORT = 42813;
const REDIRECT_PATH = "/mal/callback";
export const MAL_REDIRECT_URI = `http://localhost:${REDIRECT_PORT}${REDIRECT_PATH}`;
const TOKENS_KEY = "mal.tokens";
const SIGN_IN_TIMEOUT_MS = 5 * 60 * 1000;

interface MalTokens {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  username: string | null;
}

function readTokens(): MalTokens | null {
  const stored = appStore.get(profileKey(TOKENS_KEY));
  if (typeof stored !== "string" || !stored) return null;
  try {
    const local = isLocallySealed(stored);
    const json = local
      ? openLocally(stored)
      : safeStorage.isEncryptionAvailable()
        ? safeStorage.decryptString(Buffer.from(stored, "base64"))
        : Buffer.from(stored, "base64").toString("utf8");
    if (json == null) return null;
    const parsed = JSON.parse(json) as MalTokens;
    if (!parsed.accessToken || !parsed.refreshToken) return null;
    // Saved before 1.2.1 through the Keychain: move it off the Keychain (Mac).
    if (KEYCHAIN_FREE && !local) saveTokens(parsed);
    return parsed;
  } catch {
    return null;
  }
}

function saveTokens(tokens: MalTokens): void {
  const json = JSON.stringify(tokens);
  const payload = KEYCHAIN_FREE
    ? sealLocally(json)
    : safeStorage.isEncryptionAvailable()
      ? safeStorage.encryptString(json).toString("base64")
      : Buffer.from(json, "utf8").toString("base64");
  appStore.set(profileKey(TOKENS_KEY), payload);
}

export function getMalStatus(): MalStatus {
  const tokens = MAL_CLIENT_ID ? readTokens() : null;
  return {
    available: Boolean(MAL_CLIENT_ID),
    connected: tokens !== null,
    username: tokens?.username ?? null,
  };
}

export function disconnectMal(): MalStatus {
  appStore.delete(profileKey(TOKENS_KEY));
  return getMalStatus();
}

async function tokenRequest(params: Record<string, string>): Promise<MalTokens> {
  const res = await fetch("https://myanimelist.net/v1/oauth2/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: MAL_CLIENT_ID, ...params }).toString(),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`MyAnimeList sign-in failed (${res.status}).`);
  const data = (await res.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
  };
  if (!data.access_token || !data.refresh_token) throw new Error("MyAnimeList sent no token.");
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: Date.now() + (Number(data.expires_in) || 3600) * 1000,
    username: null,
  };
}

async function validAccessToken(): Promise<string | null> {
  const tokens = readTokens();
  if (!tokens) return null;
  if (tokens.expiresAt - Date.now() > 60_000) return tokens.accessToken;
  try {
    const next = await tokenRequest({
      grant_type: "refresh_token",
      refresh_token: tokens.refreshToken,
    });
    saveTokens({ ...next, username: tokens.username });
    return next.accessToken;
  } catch (err) {
    log.warn("[mal] refresh failed", err instanceof Error ? err.message : err);
    return null;
  }
}

async function malApi<T>(pathAndQuery: string, init?: RequestInit): Promise<T> {
  const token = await validAccessToken();
  if (!token) throw new Error("Not signed in to MyAnimeList.");
  const res = await fetch(`https://api.myanimelist.net/v2${pathAndQuery}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, ...(init?.headers ?? {}) },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`MyAnimeList returned ${res.status}.`);
  return (await res.json()) as T;
}

let pendingServer: Server | null = null;

/** Signs in through the browser (loopback redirect) and stores the tokens. */
export async function connectMal(): Promise<MalStatus> {
  if (!MAL_CLIENT_ID) return getMalStatus();
  pendingServer?.close();

  // MAL supports only the "plain" PKCE method: challenge = verifier.
  const verifier = randomBytes(64).toString("base64url").slice(0, 128);
  const state = randomBytes(16).toString("hex");

  const code = await new Promise<string>((resolve, reject) => {
    const server = createServer((req, res) => {
      const url = new URL(req.url ?? "/", MAL_REDIRECT_URI);
      if (url.pathname !== REDIRECT_PATH) {
        res.writeHead(404).end();
        return;
      }
      const ok = url.searchParams.get("state") === state && url.searchParams.get("code");
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(
        `<!doctype html><meta charset="utf-8"><title>MUX</title><body style="font-family:system-ui;background:#0a0a0a;color:#f5f5f0;display:grid;place-items:center;height:100vh;margin:0"><p>${
          ok
            ? "MyAnimeList connected. You can close this tab and go back to MUX."
            : "Sign-in failed. Try again from MUX."
        }</p></body>`
      );
      clearTimeout(timeout);
      server.close();
      pendingServer = null;
      if (ok) resolve(url.searchParams.get("code"));
      else reject(new Error("MyAnimeList sign-in was cancelled."));
    });
    const timeout = setTimeout(() => {
      server.close();
      pendingServer = null;
      reject(new Error("MyAnimeList sign-in timed out."));
    }, SIGN_IN_TIMEOUT_MS);
    server.on("error", (err) => {
      clearTimeout(timeout);
      reject(err);
    });
    // Loopback only: nothing outside this computer can reach it.
    server.listen(REDIRECT_PORT, "127.0.0.1", () => {
      pendingServer = server;
      const authUrl = new URL("https://myanimelist.net/v1/oauth2/authorize");
      authUrl.search = new URLSearchParams({
        response_type: "code",
        client_id: MAL_CLIENT_ID,
        code_challenge: verifier,
        code_challenge_method: "plain",
        state,
        redirect_uri: MAL_REDIRECT_URI,
      }).toString();
      void shell.openExternal(authUrl.toString());
    });
  });

  const tokens = await tokenRequest({
    grant_type: "authorization_code",
    code,
    code_verifier: verifier,
    redirect_uri: MAL_REDIRECT_URI,
  });
  saveTokens(tokens);
  try {
    const me = await malApi<{ name?: string }>("/users/@me");
    saveTokens({ ...tokens, username: me.name ?? null });
  } catch {
    // name is optional
  }
  return getMalStatus();
}

const malIdCache = new Map<number, { malId: number | null; episodes: number | null }>();

async function malIdFor(anilistId: number) {
  const cached = malIdCache.get(anilistId);
  if (cached) return cached;
  const data = await postAniListGraphql<{
    Media?: { idMal?: number | null; episodes?: number | null };
  }>("query ($id: Int) { Media(id: $id, type: ANIME) { idMal episodes } }", { id: anilistId });
  const result = { malId: data.Media?.idMal ?? null, episodes: data.Media?.episodes ?? null };
  malIdCache.set(anilistId, result);
  return result;
}

/**
 * Updates the MAL list entry: "watching" with the episode count, or "completed"
 * after the last episode. Never lowers progress or touches a completed entry.
 */
export async function syncMalProgress(input: MalSyncInput): Promise<void> {
  if (!MAL_CLIENT_ID || !readTokens()) return;
  const { anilistId, episodeNumber } = input;
  if (!Number.isInteger(anilistId) || anilistId <= 0) return;
  if (!Number.isInteger(episodeNumber) || episodeNumber <= 0) return;
  try {
    const { malId, episodes } = await malIdFor(anilistId);
    if (!malId) return;
    const current = await malApi<{
      my_list_status?: { status?: string; num_episodes_watched?: number };
    }>(`/anime/${malId}?fields=my_list_status`);
    const status = current.my_list_status?.status;
    const watched = current.my_list_status?.num_episodes_watched ?? 0;
    if (status === "completed") return;
    const total = input.totalEpisodes || episodes || 0;
    const finished = input.episodeCompleted && total > 0 && episodeNumber >= total;
    if (!finished && watched >= episodeNumber) return;
    await malApi(`/anime/${malId}/my_list_status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        status: finished ? "completed" : "watching",
        num_watched_episodes: String(finished ? total : episodeNumber),
      }).toString(),
    });
    log.info("[mal] synced", { malId, episodeNumber, finished });
  } catch (err) {
    log.warn("[mal] sync failed", err instanceof Error ? err.message : err);
  }
}
