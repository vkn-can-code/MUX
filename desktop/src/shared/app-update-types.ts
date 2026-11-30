export interface AppUpdateCheckResult {
  updateAvailable: boolean;
  currentVersion: string;
  latestVersion: string | null;
  releaseUrl: string | null;
  error?: string;
}

/** In-app updater state, pushed from the main process. */
export type UpdaterState =
  | { status: "idle"; currentVersion: string }
  | { status: "checking"; currentVersion: string }
  | { status: "up-to-date"; currentVersion: string; checkedAt: number }
  | {
      status: "available";
      currentVersion: string;
      version: string;
      notes: string;
      releaseUrl: string;
      /** False when this install can't update itself (dev build, Linux, read-only folder). */
      canInstall: boolean;
      reason?: string;
      sizeMb?: number;
    }
  | {
      status: "downloading";
      currentVersion: string;
      version: string;
      /** Null when the platform gives no progress (Windows / Squirrel). */
      percent: number | null;
      phase?: string;
    }
  | { status: "ready"; currentVersion: string; version: string }
  | { status: "error"; currentVersion: string; message: string; releaseUrl?: string };
