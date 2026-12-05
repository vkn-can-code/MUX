import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

import { appStore } from "@/main/store";
import type { Profile, ProfilesState } from "@/shared/profile-types";

/**
 * Profiles keep separate watch history, follows/alerts and AniList (and MAL)
 * accounts. The first profile ("default") uses the original storage keys, so
 * existing data stays where it is; other profiles prefix their keys.
 * Kept free of other app imports so any module can use it without cycles.
 */
export const DEFAULT_PROFILE_ID = "default";
const LIST_KEY = "profiles.list";
const ACTIVE_KEY = "profiles.active";
/** PIN hashes by profile id ("salt:hash", scrypt). Never sent to the renderer. */
const PINS_KEY = "profiles.pins";
export const PROFILE_COLORS = ["#D4FF3A", "#7DE3FF", "#FF7AB6", "#FFB84D", "#A78BFA", "#4ADE80"];

export function listProfiles(): Profile[] {
  const raw = appStore.get(LIST_KEY);
  const saved = Array.isArray(raw)
    ? (raw as Profile[]).filter(
        (p) =>
          p && typeof p.id === "string" && typeof p.name === "string" && p.id !== DEFAULT_PROFILE_ID
      )
    : [];
  const defaultName = appStore.get("profiles.defaultName");
  return [
    {
      id: DEFAULT_PROFILE_ID,
      name: typeof defaultName === "string" && defaultName ? defaultName : "Main",
      color: PROFILE_COLORS[0] ?? "#D4FF3A",
      createdAt: 0,
    },
    ...saved.map((p) => ({ ...p, kids: p.kids === true })),
  ].map((p) => ({ ...p, locked: hasPin(p.id) }));
}

export function saveProfiles(profiles: Profile[]): void {
  appStore.set(
    LIST_KEY,
    profiles
      .filter((p) => p.id !== DEFAULT_PROFILE_ID)
      // "locked" is derived from the PIN store, not saved.
      .map((p) => {
        const rest = { ...p };
        delete rest.locked;
        return rest;
      })
  );
}

// ---------------- PIN lock ----------------

function pins(): Record<string, string> {
  const raw = appStore.get(PINS_KEY);
  return raw && typeof raw === "object" ? (raw as Record<string, string>) : {};
}

export function hasPin(id: string): boolean {
  return typeof pins()[id] === "string";
}

export function isValidPin(pin: unknown): pin is string {
  return typeof pin === "string" && /^\d{4}$/.test(pin);
}

export function setPinHash(id: string, pin: string | null): void {
  const next = { ...pins() };
  if (pin === null) {
    delete next[id];
  } else {
    const salt = randomBytes(16);
    next[id] = `${salt.toString("hex")}:${scryptSync(pin, salt, 32).toString("hex")}`;
  }
  appStore.set(PINS_KEY, next);
}

/** Profiles unlocked since the app started (kept across window reloads). */
const unlocked = new Set<string>();
let failures = 0;
let blockedUntil = 0;
const MAX_TRIES = 5;
const BLOCK_MS = 30_000;

export type PinCheck = { ok: true } | { ok: false; retryAfterMs?: number };

/** Checks a profile's PIN; 5 wrong tries in a row block attempts for 30 seconds. */
export function checkPin(id: string, pin: unknown): PinCheck {
  const stored = pins()[id];
  if (!stored) return { ok: true };
  const now = Date.now();
  if (now < blockedUntil) return { ok: false, retryAfterMs: blockedUntil - now };
  // Asked without a PIN (to see whether one is needed): not a wrong try.
  if (pin === undefined || pin === null) return { ok: false };
  const [saltHex, hashHex] = stored.split(":");
  const ok =
    isValidPin(pin) &&
    !!saltHex &&
    !!hashHex &&
    timingSafeEqual(scryptSync(pin, Buffer.from(saltHex, "hex"), 32), Buffer.from(hashHex, "hex"));
  if (ok) {
    failures = 0;
    return { ok: true };
  }
  failures += 1;
  if (failures >= MAX_TRIES) {
    failures = 0;
    blockedUntil = now + BLOCK_MS;
    return { ok: false, retryAfterMs: BLOCK_MS };
  }
  return { ok: false };
}

/** No PIN, or its PIN was entered since the app started. */
export function isUnlocked(id: string): boolean {
  return !hasPin(id) || unlocked.has(id);
}

export function markUnlocked(id: string): void {
  unlocked.add(id);
}

/** The active profile has a PIN that hasn't been entered since the app started. */
export function isActiveLocked(): boolean {
  const id = getActiveProfileId();
  return hasPin(id) && !unlocked.has(id);
}

/** Kids profile: hides Ecchi titles on top of the adult filter. */
export function isActiveKids(): boolean {
  const id = getActiveProfileId();
  return listProfiles().some((p) => p.id === id && p.kids === true);
}

export const KIDS_HIDDEN_GENRES = ["Ecchi", "Hentai"];

export function getActiveProfileId(): string {
  const id = appStore.get(ACTIVE_KEY);
  return typeof id === "string" && listProfiles().some((p) => p.id === id)
    ? id
    : DEFAULT_PROFILE_ID;
}

export function setActiveProfileId(id: string): void {
  appStore.set(ACTIVE_KEY, id);
}

export function getProfilesState(): ProfilesState {
  return {
    profiles: listProfiles(),
    activeId: getActiveProfileId(),
    activeLocked: isActiveLocked(),
  };
}

/** Store key for the active profile (default profile: the key unchanged). */
export function profileKey(key: string, profileId = getActiveProfileId()): string {
  return profileId === DEFAULT_PROFILE_ID ? key : `profile.${profileId}.${key}`;
}

/** Watch-history file name for the active profile. */
export function historyFileName(profileId = getActiveProfileId()): string {
  return profileId === DEFAULT_PROFILE_ID
    ? "watch-history.json"
    : `watch-history-${profileId}.json`;
}

/** Keys stored per profile (removed with the profile). */
export const PROFILE_SCOPED_KEYS = [
  "anilist.accessToken",
  "mal.tokens",
  "notifications.follows",
  "notifications.items",
  "alerts.lastAiredEpisode",
];
