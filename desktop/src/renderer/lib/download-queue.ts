import { useSyncExternalStore } from "react";

/** An episode picked for download whose stream hasn't been looked up yet. */
export interface PendingDownload {
  key: string;
  showTitle: string;
  episodeIndex: number;
  mode: "sub" | "dub";
  thumbnail: string | null;
}

interface Job extends PendingDownload {
  start: () => Promise<void>;
}

let jobs: Job[] = [];
let pending: PendingDownload[] = [];
let running = false;
const listeners = new Set<() => void>();

function publish() {
  pending = jobs.map(({ key, showTitle, episodeIndex, mode, thumbnail }) => ({
    key,
    showTitle,
    episodeIndex,
    mode,
    thumbnail,
  }));
  for (const listener of listeners) listener();
}

async function work() {
  if (running) return;
  running = true;
  let first = true;
  while (jobs.length > 0) {
    // Space out lookups (1-2.5s, randomized) so a batch isn't a burst of requests.
    if (!first) await new Promise((r) => setTimeout(r, 1000 + Math.random() * 1500));
    first = false;
    const job = jobs[0];
    try {
      await job.start();
    } catch {
      // The episode reports its own error.
    }
    jobs = jobs.filter((j) => j !== job);
    publish();
  }
  running = false;
}

/**
 * Starts downloads one at a time, app-wide, so a batch keeps going after you
 * leave the show page and the Downloads page can list what's still waiting.
 */
export function queueDownloads(items: Job[]): void {
  const fresh = items.filter((item) => !jobs.some((j) => j.key === item.key));
  if (fresh.length === 0) return;
  jobs = [...jobs, ...fresh];
  publish();
  void work();
}

/** Episodes queued but not yet handed to the downloader. */
export function usePendingDownloads(): PendingDownload[] {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => pending
  );
}
