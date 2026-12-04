import { BrowserWindow, Notification } from "electron";

import { postAniListGraphql } from "@/main/ipc/anilist/anilist-api";
import {
  getAniListViewerId,
  postAniListAuthedGraphql,
} from "@/main/ipc/anilist/anilist-authed-api";
import { getStoredAniListAccessToken } from "@/main/ipc/anilist/anilist-oauth";
import { profileKey } from "@/main/profile-store";
import { appStore } from "@/main/store";
import type {
  AppNotification,
  FollowedShow,
  NotificationSettings,
} from "@/shared/notification-types";

/**
 * New-episode notifications for:
 *  - shows the user follows in Openanime (any AniList media, no account needed), and
 *  - optionally the user's AniList "Watching" list.
 *
 * Cheap by design: one batched AniList request per source every 30 minutes, in the
 * main process. The UI is told about new items by a push event; it never polls.
 */

const SETTINGS_KEY = "notifications.settings";
const FOLLOWS_KEY = "notifications.follows";
const ITEMS_KEY = "notifications.items";
const LAST_SEEN_KEY = "alerts.lastAiredEpisode";
/** Pre-existing toggle from the first version of AniList alerts; migrated once. */
const LEGACY_ENABLED_KEY = "alerts.newEpisodes";

const FIRST_CHECK_DELAY_MS = 60 * 1000;
const CHECK_INTERVAL_MS = 30 * 60 * 1000;
const MAX_ITEMS = 100;
const MAX_WATCHING_PAGES = 4;

export const NOTIFICATIONS_CHANGED_EVENT = "notifications:changed";

interface AiringMedia {
  id: number;
  status?: string | null;
  title?: { english?: string | null; romaji?: string | null } | null;
  coverImage?: { large?: string | null } | null;
  nextAiringEpisode?: { episode?: number | null } | null;
}

const FOLLOWED_AIRING_QUERY = `
  query ($ids: [Int]) {
    Page(page: 1, perPage: 50) {
      media(id_in: $ids, type: ANIME) {
        id
        status
        title { english romaji }
        coverImage { large }
        nextAiringEpisode { episode }
      }
    }
  }
`;

const WATCHING_AIRING_QUERY = `
  query ($userId: Int, $page: Int) {
    Page(page: $page, perPage: 50) {
      pageInfo { hasNextPage }
      mediaList(userId: $userId, status: CURRENT, type: ANIME) {
        media {
          id
          status
          title { english romaji }
          coverImage { large }
          nextAiringEpisode { episode }
        }
      }
    }
  }
`;

let timer: ReturnType<typeof setInterval> | null = null;
let firstCheckTimer: ReturnType<typeof setTimeout> | null = null;
let checking = false;

// ---------- settings / follows / items ----------

export function getNotificationSettings(): NotificationSettings {
  const saved = appStore.get(SETTINGS_KEY) as Partial<NotificationSettings> | undefined;
  const legacy = appStore.get(LEGACY_ENABLED_KEY) as boolean | undefined;
  return {
    desktop: saved?.desktop ?? true,
    anilistWatching: saved?.anilistWatching ?? legacy ?? true,
  };
}

export function setNotificationSettings(
  patch: Partial<NotificationSettings>
): NotificationSettings {
  const next = { ...getNotificationSettings(), ...patch };
  appStore.set(SETTINGS_KEY, next);
  return next;
}

export function getFollows(): FollowedShow[] {
  const raw = appStore.get(profileKey(FOLLOWS_KEY));
  return Array.isArray(raw) ? (raw as FollowedShow[]) : [];
}

export function followShow(show: Omit<FollowedShow, "followedAt">): FollowedShow[] {
  if (!Number.isInteger(show.anilistId) || show.anilistId <= 0) return getFollows();
  const rest = getFollows().filter((f) => f.anilistId !== show.anilistId);
  const next = [{ ...show, followedAt: Date.now() }, ...rest];
  appStore.set(profileKey(FOLLOWS_KEY), next);
  broadcast();
  // Check soon so a just-followed airing show gets its baseline recorded.
  setTimeout(() => void checkForNewEpisodes(), 5000);
  return next;
}

export function unfollowShow(anilistId: number): FollowedShow[] {
  const next = getFollows().filter((f) => f.anilistId !== anilistId);
  appStore.set(profileKey(FOLLOWS_KEY), next);
  broadcast();
  return next;
}

export function getNotifications(): AppNotification[] {
  const raw = appStore.get(profileKey(ITEMS_KEY));
  return Array.isArray(raw) ? (raw as AppNotification[]) : [];
}

export function markNotificationsRead(ids?: string[]): AppNotification[] {
  const set = ids ? new Set(ids) : null;
  const next = getNotifications().map((n) => (!set || set.has(n.id) ? { ...n, read: true } : n));
  appStore.set(profileKey(ITEMS_KEY), next);
  broadcast();
  return next;
}

export function clearNotifications(): AppNotification[] {
  appStore.set(profileKey(ITEMS_KEY), []);
  broadcast();
  return [];
}

function broadcast(): void {
  for (const win of BrowserWindow.getAllWindows()) {
    // Hidden provider windows have no listener, so sending to them is a no-op.
    if (!win.isDestroyed()) {
      win.webContents.send(NOTIFICATIONS_CHANGED_EVENT);
    }
  }
}

function focusMainWindow(): BrowserWindow | null {
  const win = BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && w.isVisible());
  if (!win) return null;
  if (win.isMinimized()) win.restore();
  win.focus();
  return win;
}

// ---------- checking ----------

function latestAired(media: AiringMedia): number | null {
  const next = media.nextAiringEpisode?.episode;
  if (media.status !== "RELEASING" || typeof next !== "number") return null;
  return next - 1 >= 1 ? next - 1 : null;
}

async function fetchFollowedAiring(ids: number[]): Promise<AiringMedia[]> {
  if (ids.length === 0) return [];
  const out: AiringMedia[] = [];
  // AniList caps a page at 50; follow lists past that are checked in chunks.
  for (let i = 0; i < ids.length; i += 50) {
    const data = await postAniListGraphql<{ Page?: { media?: AiringMedia[] | null } | null }>(
      FOLLOWED_AIRING_QUERY,
      { ids: ids.slice(i, i + 50) }
    );
    out.push(...(data.Page?.media ?? []));
  }
  return out;
}

async function fetchWatchingAiring(): Promise<AiringMedia[]> {
  const userId = await getAniListViewerId();
  const out: AiringMedia[] = [];
  for (let page = 1; page <= MAX_WATCHING_PAGES; page++) {
    const data = await postAniListAuthedGraphql<{
      Page?: {
        pageInfo?: { hasNextPage?: boolean | null } | null;
        mediaList?: Array<{ media?: AiringMedia | null } | null> | null;
      } | null;
    }>(WATCHING_AIRING_QUERY, { userId, page });
    for (const row of data.Page?.mediaList ?? []) if (row?.media) out.push(row.media);
    if (!data.Page?.pageInfo?.hasNextPage) break;
  }
  return out;
}

export async function checkForNewEpisodes(): Promise<void> {
  if (checking) return;
  checking = true;
  try {
    const settings = getNotificationSettings();
    const follows = getFollows();
    const followById = new Map(follows.map((f) => [f.anilistId, f]));

    const sources: Array<{ media: AiringMedia; source: AppNotification["source"] }> = [];
    try {
      for (const media of await fetchFollowedAiring([...followById.keys()])) {
        sources.push({ media, source: "follow" });
      }
    } catch {
      // offline / rate limited: try again next tick
    }
    if (settings.anilistWatching && getStoredAniListAccessToken()) {
      try {
        for (const media of await fetchWatchingAiring()) {
          if (!followById.has(media.id)) sources.push({ media, source: "anilist" });
        }
      } catch {
        // token expired or offline
      }
    }
    if (sources.length === 0) return;

    const lastSeen =
      (appStore.get(profileKey(LAST_SEEN_KEY)) as Record<string, number> | undefined) ?? {};
    const nextSeen: Record<string, number> = { ...lastSeen };
    const fresh: AppNotification[] = [];

    for (const { media, source } of sources) {
      const aired = latestAired(media);
      if (aired == null) continue;
      const key = String(media.id);
      const previous = lastSeen[key];
      nextSeen[key] = aired;
      // First sighting records the baseline only.
      if (previous == null || aired <= previous) continue;
      const follow = followById.get(media.id);
      fresh.push({
        id: `${media.id}-${aired}`,
        anilistId: media.id,
        title: follow?.title ?? media.title?.english ?? media.title?.romaji ?? "Unknown show",
        coverUrl: follow?.coverUrl ?? media.coverImage?.large ?? null,
        episode: aired,
        providerId: follow?.providerId,
        provider: follow?.provider,
        source,
        createdAt: Date.now(),
        read: false,
      });
    }
    appStore.set(profileKey(LAST_SEEN_KEY), nextSeen);
    if (fresh.length === 0) return;

    const existing = getNotifications().filter((n) => !fresh.some((f) => f.id === n.id));
    appStore.set(profileKey(ITEMS_KEY), [...fresh, ...existing].slice(0, MAX_ITEMS));
    broadcast();

    if (settings.desktop && Notification.isSupported()) {
      // One desktop notification per check, so a batch doesn't spam the OS.
      const first = fresh[0];
      const notification = new Notification({
        title: fresh.length === 1 ? "New episode out" : `${fresh.length} new episodes out`,
        body:
          fresh.length === 1
            ? `${first.title} - Episode ${first.episode}`
            : fresh
                .map((f) => `${f.title} - Ep ${f.episode}`)
                .slice(0, 3)
                .join("\n"),
      });
      notification.on("click", () => {
        const win = focusMainWindow();
        win?.webContents.send("notifications:open-center");
      });
      notification.show();
    }
  } finally {
    checking = false;
  }
}

export function startNewEpisodeAlerts(): void {
  if (timer) return;
  firstCheckTimer = setTimeout(() => {
    firstCheckTimer = null;
    void checkForNewEpisodes();
  }, FIRST_CHECK_DELAY_MS);
  timer = setInterval(() => void checkForNewEpisodes(), CHECK_INTERVAL_MS);
}

export function stopNewEpisodeAlerts(): void {
  if (firstCheckTimer) clearTimeout(firstCheckTimer);
  if (timer) clearInterval(timer);
  firstCheckTimer = null;
  timer = null;
}

// Kept for the existing Settings switch (AniList Watching alerts).
export function getNewEpisodeAlertsEnabled(): boolean {
  return getNotificationSettings().anilistWatching;
}

export function setNewEpisodeAlertsEnabled(enabled: boolean): boolean {
  return setNotificationSettings({ anilistWatching: enabled }).anilistWatching;
}
