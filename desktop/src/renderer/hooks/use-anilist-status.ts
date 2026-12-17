import { useEffect, useSyncExternalStore } from "react";

import type { AniListIntegrationStatus } from "@/shared/types";

interface AniListStatusSnapshot {
  status: AniListIntegrationStatus;
  /** True until the first answer arrives; later checks keep showing the last status. */
  loading: boolean;
}

/**
 * One AniList status for the whole window. The sidebar, Settings, Bookmarks and
 * the rest all read it, so connecting or disconnecting anywhere updates every
 * one of them at once, and the main process can announce changes it makes itself
 * (a token AniList rejected).
 */
let snapshot: AniListStatusSnapshot = { status: { connected: false }, loading: true };
const listeners = new Set<() => void>();
let running: Promise<void> | null = null;
let queued: Promise<void> | null = null;
let listeningToMain = false;

function publish(next: AniListStatusSnapshot): void {
  snapshot = next;
  for (const listener of listeners) listener();
}

function check(): Promise<void> {
  const run: Promise<void> = window.anilist
    .getStatus()
    .then(
      (status) => publish({ status, loading: false }),
      // The check itself failed (not AniList being down): keep what we knew.
      () => publish({ status: snapshot.status, loading: false })
    )
    .finally(() => {
      if (running === run) running = null;
    });
  running = run;
  return run;
}

/** Asks the main process again; every screen showing the status updates. */
export function refreshAniListStatus(): Promise<void> {
  if (running === null) return check();
  // A check is under way but may have started before this change: run one more after it.
  queued ??= running.then(() => {
    queued = null;
    return check();
  });
  return queued;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (!listeningToMain) {
    listeningToMain = true;
    window.anilist.onStatusChange(() => {
      void refreshAniListStatus();
    });
  }
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): AniListStatusSnapshot {
  return snapshot;
}

export function useAniListStatus(): {
  status: AniListIntegrationStatus;
  loading: boolean;
  refresh: () => Promise<void>;
} {
  const { status, loading } = useSyncExternalStore(subscribe, getSnapshot);

  // Each screen checks again when it opens. The main process answers from its
  // cache unless the last check is old, so this doesn't hit AniList every time.
  useEffect(() => {
    void refreshAniListStatus();
  }, []);

  return { status, loading, refresh: refreshAniListStatus };
}
