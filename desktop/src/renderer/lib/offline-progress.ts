import type { DownloadItem } from "@/shared/download-types";

/**
 * Playback position of downloaded episodes (played in MUX's offline player),
 * keyed by download id. Drives "Resume" in the Downloads library.
 */
export interface OfflineProgress {
  /** Seconds played. */
  t: number;
  /** Duration in seconds. */
  d: number;
  /** Last played (ms). */
  at: number;
}

const STORAGE_KEY = "oa:offlineProgress";
const MAX_ENTRIES = 500;

export function readOfflineProgress(): Record<string, OfflineProgress> {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "{}") as unknown;
    return parsed && typeof parsed === "object" ? (parsed as Record<string, OfflineProgress>) : {};
  } catch {
    return {};
  }
}

export function saveOfflineProgress(id: string, t: number, d: number): void {
  if (!Number.isFinite(t) || !Number.isFinite(d) || d <= 0) return;
  const all = readOfflineProgress();
  all[id] = { t, d, at: Date.now() };
  const ids = Object.keys(all);
  if (ids.length > MAX_ENTRIES) {
    ids
      .sort((a, b) => (all[a]?.at ?? 0) - (all[b]?.at ?? 0))
      .slice(0, ids.length - MAX_ENTRIES)
      .forEach((k) => delete all[k]);
  }
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
  } catch {
    // not remembered this time
  }
}

/** True when the episode was played to the end (or marked watched). */
export function isOfflineFinished(item: DownloadItem, p?: OfflineProgress, ratio = 0.9): boolean {
  return Boolean(item.watchedAt) || (p ? p.t / p.d >= ratio : false);
}

/**
 * Episode to resume for a title: the last one played if unfinished, else the next
 * episode after it, else the first unfinished one.
 */
export function resumeTarget(
  episodes: DownloadItem[],
  ratio = 0.9
): { item: DownloadItem; partial: boolean } | null {
  if (episodes.length === 0) return null;
  const progress = readOfflineProgress();
  const sorted = [...episodes].sort((a, b) => a.episodeIndex - b.episodeIndex);
  const last = sorted
    .filter((e) => progress[e.id])
    .sort((a, b) => (progress[b.id]?.at ?? 0) - (progress[a.id]?.at ?? 0))[0];
  if (last) {
    if (!isOfflineFinished(last, progress[last.id], ratio)) return { item: last, partial: true };
    const next = sorted.find((e) => e.episodeIndex > last.episodeIndex);
    if (next) return { item: next, partial: false };
  }
  const firstUnfinished = sorted.find((e) => !isOfflineFinished(e, progress[e.id], ratio));
  return firstUnfinished ? { item: firstUnfinished, partial: false } : null;
}
