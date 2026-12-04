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
    ...saved,
  ];
}

export function saveProfiles(profiles: Profile[]): void {
  appStore.set(
    LIST_KEY,
    profiles.filter((p) => p.id !== DEFAULT_PROFILE_ID)
  );
}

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
  return { profiles: listProfiles(), activeId: getActiveProfileId() };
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
