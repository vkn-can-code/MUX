import { randomUUID } from "crypto";
import { BrowserWindow, ipcMain } from "electron";
import { accessSync, constants } from "fs";
import { rm } from "fs/promises";
import path from "path";

import { downloadManager } from "@/main/ipc/download/download-manager";
import { resolveFfmpegPath } from "@/main/stream-proxy";
import type { UpscaleExportJob, UpscaleExportSize } from "@/shared/upscale-types";

import {
  UPSCALE_CANCEL_CHANNEL,
  UPSCALE_LIST_CHANNEL,
  UPSCALE_PROGRESS_EVENT,
  UPSCALE_START_CHANNEL,
} from "./upscale-channels";
import { ExportCancelledError, runExport } from "./upscale-runner";

const IS_WINDOWS = process.platform === "win32";
const BINARY = IS_WINDOWS ? "linefield-export.exe" : "linefield-export";

const SIZES: Record<UpscaleExportSize, { height: number; label: string }> = {
  "4k": { height: 2160, label: "4K" },
  "8k": { height: 4320, label: "8K" },
  // HEVC stops at 8K, so 16K is a folder of PNG frames.
  "16k": { height: 8640, label: "16K" },
};

/** The export tool: shipped next to ffmpeg, or the local Cargo build in development. */
function resolveExportBinary(): string | null {
  const candidates = [
    path.join(process.resourcesPath, BINARY),
    path.join(process.cwd(), "bin", BINARY),
    path.join(process.cwd(), "native", "linefield-export", "target", "release", BINARY),
    path.join(process.cwd(), "desktop", "native", "linefield-export", "target", "release", BINARY),
  ];
  for (const candidate of candidates) {
    try {
      accessSync(candidate, IS_WINDOWS ? constants.F_OK : constants.X_OK);
      return candidate;
    } catch {
      // Try the next one.
    }
  }
  return null;
}

const jobs = new Map<string, UpscaleExportJob>();
const cancels = new Map<string, () => void>();
let lastSentAt = 0;

function publish(job: UpscaleExportJob, force = false): void {
  jobs.set(job.id, job);
  // Progress at most 4 times a second; state changes always.
  const now = Date.now();
  if (!force && now - lastSentAt < 250) return;
  lastSentAt = now;
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(UPSCALE_PROGRESS_EVENT, job);
  }
}

function startExport(downloadId: unknown, size: unknown): UpscaleExportJob {
  if (typeof downloadId !== "string" || !(typeof size === "string" && size in SIZES)) {
    throw new Error("Invalid upscale request");
  }
  const target = SIZES[size as UpscaleExportSize];
  // Only files MUX downloaded itself: the renderer never passes a path.
  const item = downloadManager.getCompleted(downloadId);
  if (!item) throw new Error("That download isn't finished or no longer exists.");
  if ([...jobs.values()].some((job) => job.status === "running")) {
    throw new Error("Another upscale is still running. Wait for it, or cancel it first.");
  }
  const binary = resolveExportBinary();
  if (!binary)
    throw new Error("The Line Field export tool is missing. Reinstalling MUX puts it back.");
  const ffmpeg = resolveFfmpegPath();
  if (!ffmpeg) throw new Error("MUX's video converter (ffmpeg) is missing.");

  const parsed = path.parse(item.savePath);
  const pngFrames = size === "16k";
  const output = pngFrames
    ? path.join(parsed.dir, `${parsed.name} [Line Field ${target.label} frames]`)
    : path.join(parsed.dir, `${parsed.name} [Line Field ${target.label}].mp4`);
  const job: UpscaleExportJob = {
    id: randomUUID(),
    downloadId,
    size: size as UpscaleExportSize,
    status: "running",
    done: 0,
    total: 0,
  };
  publish(job, true);

  const run = runExport(
    {
      binary,
      ffmpeg,
      input: item.savePath,
      output,
      height: target.height,
      encoder: pngFrames ? "png" : undefined,
    },
    (done, total) => publish({ ...job, done, total: Math.max(total, done) })
  );
  cancels.set(job.id, run.cancel);
  const latest = () => jobs.get(job.id) ?? job;
  run.finished
    .then(() => publish({ ...latest(), status: "done", outputPath: output }, true))
    .catch(async (err: unknown) => {
      const cancelled = err instanceof ExportCancelledError;
      // A cancelled or failed export leaves a partial file behind: remove it.
      await rm(output, { recursive: true, force: true }).catch(() => undefined);
      publish(
        {
          ...latest(),
          status: cancelled ? "cancelled" : "error",
          error: cancelled ? undefined : err instanceof Error ? err.message : String(err),
        },
        true
      );
      if (!cancelled) console.warn("[upscale-export] failed", { size, message: String(err) });
    })
    .finally(() => cancels.delete(job.id));
  return job;
}

export function addUpscaleListeners() {
  ipcMain.handle(UPSCALE_START_CHANNEL, (_event, downloadId: unknown, size: unknown) =>
    startExport(downloadId, size)
  );
  ipcMain.handle(UPSCALE_CANCEL_CHANNEL, (_event, jobId: unknown) => {
    if (typeof jobId === "string") cancels.get(jobId)?.();
  });
  ipcMain.handle(UPSCALE_LIST_CHANNEL, () => [...jobs.values()]);
}

/** Stops a running export when the app quits (the tool would otherwise keep going). */
export function cancelUpscaleExports(): void {
  for (const cancel of cancels.values()) cancel();
}
