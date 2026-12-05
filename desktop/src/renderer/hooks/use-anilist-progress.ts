import { useEffect, useState } from "react";

/** AniList progress for a show on the viewer's list: episodes watched and total. */
export interface TrackerProgress {
  progress: number;
  episodes: number | null;
}

/**
 * Episodes watched per AniList show on the viewer's Watching and Rewatching
 * lists, so Continue watching can pick up where another device left off.
 * Empty when AniList isn't connected or can't be reached.
 */
export function useAniListProgress(): Map<number, TrackerProgress> {
  const [byMedia, setByMedia] = useState<Map<number, TrackerProgress>>(() => new Map());
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const status = await window.anilist.getStatus();
        if (!status.connected) return;
        const next = new Map<number, TrackerProgress>();
        for (const list of ["CURRENT", "REPEATING"] as const) {
          // The two most recently updated pages cover what anyone is mid-way through.
          for (let page = 1; page <= 2; page++) {
            const result = await window.anilist.getMediaList(list, page);
            for (const entry of result.entries) {
              next.set(entry.media.id, {
                progress: entry.progress ?? 0,
                episodes: entry.media.episodes ?? null,
              });
            }
            if (!result.pageInfo.hasNextPage) break;
          }
        }
        if (!cancelled) setByMedia(next);
      } catch {
        // Offline or signed out: Continue watching uses local history only.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);
  return byMedia;
}

/**
 * The episode to play next when AniList is ahead of this computer's history
 * (watched on another device), or null when local history is current.
 */
export function aheadOnAniList(
  localEpisode: number,
  tracker: TrackerProgress | undefined
): number | null {
  if (!tracker || tracker.progress < localEpisode) return null;
  const next = tracker.progress + 1;
  if (tracker.episodes != null && next > tracker.episodes) return null;
  return next;
}
