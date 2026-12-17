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
  /** Upscaler on the GPU (local, no internet): off or MUX's Line Field. */
  upscaler: "off" | "linefield";
  /** Line Field output: the screen's own pixels, or forced 8K/16K. */
  upscaleOutput: "auto" | "8k" | "16k";
  /**
   * Line Field's AI restore before upscaling (Anime4K's Restore network at the
   * video's own size): best (large model), fast (medium) or off.
   */
  lineFieldRestore: "best" | "fast" | "off";
  /** Skip redrawing repeated frames (anime holds drawings for 2-3 frames). */
  frameReuse: boolean;
  /** The player stops suggesting frame reuse. */
  frameReuseNoAsk: boolean;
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
  upscaler: "off",
  upscaleOutput: "auto",
  lineFieldRestore: "best",
  frameReuse: false,
  frameReuseNoAsk: false,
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
      const parsed = JSON.parse(raw) as Partial<PlayerPreferences> & { anime4k?: unknown };
      const { anime4k: legacyMode, ...rest } = parsed;
      const merged = { ...DEFAULTS, ...rest };
      // Before 1.4 the setting was "anime4k", with Anime4K's own modes as well.
      // Anyone who had an upscaler on keeps one: Line Field.
      if (parsed.upscaler === undefined && typeof legacyMode === "string") {
        merged.upscaler = legacyMode === "off" ? "off" : "linefield";
      }
      if (!["off", "linefield"].includes(merged.upscaler)) merged.upscaler = "off";
      if (!["auto", "8k", "16k"].includes(merged.upscaleOutput)) merged.upscaleOutput = "auto";
      if (!["best", "fast", "off"].includes(merged.lineFieldRestore)) {
        merged.lineFieldRestore = "best";
      }
      merged.frameReuse = merged.frameReuse === true;
      merged.frameReuseNoAsk = merged.frameReuseNoAsk === true;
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
