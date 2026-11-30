import { useEffect, useState } from "react";

/**
 * Player preferences shared by the player and the Settings page. Stored in
 * localStorage (persists across app restarts) and synced live between every
 * component using the hook.
 */
export interface PlayerPreferences {
  /** Jump past intros automatically when timestamps are known. */
  autoSkipIntro: boolean;
  /** Jump past outros automatically (or go to the next episode). */
  autoSkipOutro: boolean;
  /** Start the next episode after a short countdown. */
  autoplayNext: boolean;
  /** Try other sources automatically when the current one fails to load. */
  autoSwitchSource: boolean;
}

const STORAGE_KEY = "oa:playerPreferences";
/** Pre-existing key from the first autoplay toggle; read once for migration. */
const LEGACY_AUTONEXT_KEY = "oa:autoNextEpisode";
const CHANGE_EVENT = "oa:player-preferences-change";

const DEFAULTS: PlayerPreferences = {
  autoSkipIntro: false,
  autoSkipOutro: false,
  autoplayNext: true,
  autoSwitchSource: true,
};

export function readPlayerPreferences(): PlayerPreferences {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PlayerPreferences>;
      return { ...DEFAULTS, ...parsed };
    }
    const legacy = window.localStorage.getItem(LEGACY_AUTONEXT_KEY);
    return legacy == null ? DEFAULTS : { ...DEFAULTS, autoplayNext: legacy !== "0" };
  } catch {
    return DEFAULTS;
  }
}

export function updatePlayerPreferences(patch: Partial<PlayerPreferences>): PlayerPreferences {
  const next = { ...readPlayerPreferences(), ...patch };
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Storage unavailable: still apply for this session via the event below.
  }
  window.dispatchEvent(new CustomEvent<PlayerPreferences>(CHANGE_EVENT, { detail: next }));
  return next;
}

export function usePlayerPreferences(): [
  PlayerPreferences,
  (patch: Partial<PlayerPreferences>) => void,
] {
  const [prefs, setPrefs] = useState<PlayerPreferences>(readPlayerPreferences);

  useEffect(() => {
    const onChange = (event: Event) => {
      setPrefs((event as CustomEvent<PlayerPreferences>).detail);
    };
    window.addEventListener(CHANGE_EVENT, onChange);
    return () => {
      window.removeEventListener(CHANGE_EVENT, onChange);
    };
  }, []);

  return [prefs, updatePlayerPreferences];
}
