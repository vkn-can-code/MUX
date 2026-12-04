/**
 * Playback settings remembered per show: speed, volume and subtitle timing offset.
 * One small localStorage record per show, capped so it can't grow without bound.
 */
export interface ShowPlaybackPrefs {
  /** 0.25–4, 1 = normal. */
  speed?: number;
  /** 0–1. */
  volume?: number;
  /** Seconds to shift subtitles by: positive shows them later, negative earlier. */
  subtitleOffsetSec?: number;
  updatedAt?: number;
}

const STORAGE_KEY = "oa:showPlaybackPrefs";
const MAX_SHOWS = 300;
export const SUBTITLE_OFFSET_LIMIT_SEC = 30;

type Store = Record<string, ShowPlaybackPrefs>;

function readStore(): Store {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : null;
    return parsed && typeof parsed === "object" ? (parsed as Store) : {};
  } catch {
    return {};
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function readShowPlaybackPrefs(showKey: string | null | undefined): ShowPlaybackPrefs {
  if (!showKey) return {};
  const entry = readStore()[showKey];
  if (!entry) return {};
  return {
    speed:
      typeof entry.speed === "number" && Number.isFinite(entry.speed)
        ? clamp(entry.speed, 0.25, 4)
        : undefined,
    volume:
      typeof entry.volume === "number" && Number.isFinite(entry.volume)
        ? clamp(entry.volume, 0, 1)
        : undefined,
    subtitleOffsetSec:
      typeof entry.subtitleOffsetSec === "number" && Number.isFinite(entry.subtitleOffsetSec)
        ? clamp(entry.subtitleOffsetSec, -SUBTITLE_OFFSET_LIMIT_SEC, SUBTITLE_OFFSET_LIMIT_SEC)
        : undefined,
  };
}

export function updateShowPlaybackPrefs(
  showKey: string | null | undefined,
  patch: ShowPlaybackPrefs
): void {
  if (!showKey) return;
  const store = readStore();
  store[showKey] = { ...store[showKey], ...patch, updatedAt: Date.now() };
  const keys = Object.keys(store);
  if (keys.length > MAX_SHOWS) {
    // Drop the least recently changed shows.
    keys
      .sort((a, b) => (store[a]?.updatedAt ?? 0) - (store[b]?.updatedAt ?? 0))
      .slice(0, keys.length - MAX_SHOWS)
      .forEach((k) => delete store[k]);
  }
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Storage unavailable: not remembered this time.
  }
}
