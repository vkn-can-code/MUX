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
  /**
   * Percent of an episode that counts as watched (history, AniList/MAL progress,
   * watched downloads). Below 100 so the ending song doesn't have to play out.
   */
  watchedPercent: number;
  /** Anime4K upscaler on the GPU (local, no internet): off, sharpen, upscale or max. */
  anime4k: "off" | "sharpen" | "upscale" | "max";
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
  watchedPercent: 85,
  anime4k: "off",
};

/** Choices offered in Settings. */
export const WATCHED_PERCENT_OPTIONS = [70, 75, 80, 85, 90, 95] as const;

/** Fraction (0–1) of an episode that counts as watched, from the saved preference. */
export function watchedRatio(prefs: PlayerPreferences = readPlayerPreferences()): number {
  const pct = Number(prefs.watchedPercent);
  return Number.isFinite(pct) && pct >= 50 && pct <= 100
    ? pct / 100
    : DEFAULTS.watchedPercent / 100;
}

export function readPlayerPreferences(): PlayerPreferences {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PlayerPreferences>;
      const merged = { ...DEFAULTS, ...parsed };
      // Names before the upscaler update: light -> sharpen, strong -> upscale.
      const legacy = merged.anime4k as string;
      if (legacy === "light") merged.anime4k = "sharpen";
      else if (legacy === "strong") merged.anime4k = "upscale";
      else if (!["off", "sharpen", "upscale", "max"].includes(legacy)) merged.anime4k = "off";
      return merged;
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
