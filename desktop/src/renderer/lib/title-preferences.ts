import { useCallback, useEffect, useState } from "react";

import type { StreamProviderName } from "@/shared/stream-providers";
import {
  ANILIST_TITLE_LANGUAGES,
  type TitleInput,
  type TitleLanguage,
  getStreamProviderTitleLanguages,
  isTitleLanguage,
  pickTitle,
} from "@/shared/utils/title";

/**
 * Title language preference (NEX-15). Stored in localStorage like the other
 * preferences and synced live between every component using the hook, so
 * changing it in Settings updates open screens without a restart.
 */
export interface TitlePreferences {
  titleLanguage: TitleLanguage;
}

const STORAGE_KEY = "oa:titlePreferences";
const CHANGE_EVENT = "oa:title-preferences-change";

export const DEFAULT_TITLE_PREFERENCES: TitlePreferences = { titleLanguage: "english" };

export function readTitlePreferences(): TitlePreferences {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_TITLE_PREFERENCES;
    const parsed = JSON.parse(raw) as Partial<TitlePreferences>;
    return isTitleLanguage(parsed.titleLanguage)
      ? { titleLanguage: parsed.titleLanguage }
      : DEFAULT_TITLE_PREFERENCES;
  } catch {
    return DEFAULT_TITLE_PREFERENCES;
  }
}

export function updateTitlePreferences(patch: Partial<TitlePreferences>): TitlePreferences {
  const next = { ...readTitlePreferences(), ...patch };
  if (!isTitleLanguage(next.titleLanguage)) next.titleLanguage = "english";
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Storage unavailable: still apply for this session via the event below.
  }
  window.dispatchEvent(new CustomEvent<TitlePreferences>(CHANGE_EVENT, { detail: next }));
  return next;
}

/** Current preferred title language; re-renders when it changes. */
export function useTitleLanguage(): TitleLanguage {
  const [prefs, setPrefs] = useState<TitlePreferences>(readTitlePreferences);
  useEffect(() => {
    const onChange = (event: Event) => {
      setPrefs((event as CustomEvent<TitlePreferences>).detail);
    };
    window.addEventListener(CHANGE_EVENT, onChange);
    return () => {
      window.removeEventListener(CHANGE_EVENT, onChange);
    };
  }, []);
  return prefs.titleLanguage;
}

/**
 * The one hook every screen uses to display a title (design-spec §4):
 * `const title = useTitle(); title(show.title, show.providerId)`.
 */
export function useTitle(): (
  title: TitleInput | null | undefined,
  fallback?: string | null
) => string {
  const language = useTitleLanguage();
  return useCallback((title, fallback) => pickTitle(title, language, fallback), [language]);
}

/**
 * Languages to offer in Settings: AniList (used whenever a show has an AniList id)
 * plus whatever the active stream source returns.
 */
export function availableTitleLanguages(provider?: StreamProviderName): TitleLanguage[] {
  const set = new Set<TitleLanguage>(ANILIST_TITLE_LANGUAGES);
  if (provider) for (const l of getStreamProviderTitleLanguages(provider)) set.add(l);
  return (["english", "romaji", "native"] as const).filter((l) => set.has(l));
}

/**
 * Display title for a stored download. Downloads keep their show's title variants
 * in `history.episode.title` (older items only have the single `showTitle` string,
 * which is shown as-is).
 */
export function downloadDisplayTitle(
  item: { showTitle: string; history?: { episode: { title: TitleInput } } },
  language: TitleLanguage
): string {
  return pickTitle(item.history?.episode.title, language, item.showTitle);
}

/** Labels and examples for the Settings control (design-spec NEX-12 §2). */
export const TITLE_LANGUAGE_OPTIONS: Record<TitleLanguage, { label: string; example: string }> = {
  english: { label: "English", example: "Attack on Titan" },
  romaji: { label: "Romaji", example: "Shingeki no Kyojin" },
  native: { label: "Native", example: "進撃の巨人" },
};
