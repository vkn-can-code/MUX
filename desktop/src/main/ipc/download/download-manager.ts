import { ChildProcessWithoutNullStreams, spawn } from "child_process";
import { BrowserWindow, Notification, app, dialog, shell } from "electron";
import { existsSync, unlinkSync } from "fs";
import { mkdir, rename, rm, stat, statfs } from "fs/promises";
import path from "path";

import { getElectronUserAgent } from "@/main/electron-user-agent";
import { appStore } from "@/main/store";
import {
  buildLocalProxyInputUrl,
  getInputPermissiveHlsArgs,
  probeDurationFromHlsPlaylist,
  resolveFfmpegPath,
} from "@/main/stream-proxy";
import type {
  DownloadHistoryRef,
  DownloadItem,
  DownloadSettings,
  DownloadShowLink,
  DownloadStorageShow,
  DownloadStorageUsage,
  StartDownloadParams,
  WatchedEpisodeRef,
} from "@/shared/download-types";
import { isHlsPlaylistUrl } from "@/shared/utils/hls-url";

import {
  DOWNLOAD_LIBRARY_CHANGED_EVENT,
  DOWNLOAD_PROGRESS_EVENT_CHANNEL,
} from "./download-channels";

function sanitizeFilename(name: string): string {
  return name
    .replace(/[/\\?%*:|"<>]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}

function getUniqueSavePath(
  dir: string,
  baseName: string,
  ext = ".mp4"
): { savePath: string; fileName: string } {
  let candidate = `${baseName}${ext}`;
  let fullPath = path.join(dir, candidate);
  let count = 1;
  while (existsSync(fullPath)) {
    candidate = `${baseName} (${count})${ext}`;
    fullPath = path.join(dir, candidate);
    count++;
  }
  return { savePath: fullPath, fileName: candidate };
}

/** ffmpeg processes allowed at once; extra downloads wait as "queued". */
const MAX_CONCURRENT_DOWNLOADS = 2;
/**
 * Minimum gap between starting downloads, plus random jitter, so a batch doesn't
 * open many connections to the source at once (bursts are what trip rate limits).
 */
const START_GAP_MS = 4000;
const START_JITTER_MS = 4000;

function isHistoryRef(x: unknown): x is DownloadHistoryRef {
  if (!x || typeof x !== "object") return false;
  const r = x as Record<string, unknown>;
  const ep = r.episode as Record<string, unknown> | undefined;
  return (
    typeof r.provider === "string" &&
    !!ep &&
    typeof ep.providerId === "string" &&
    typeof ep.index === "number" &&
    (ep.mode === "sub" || ep.mode === "dub")
  );
}

class DownloadManager {
  private downloads = new Map<string, DownloadItem>();
  /** Ids of downloads holding a concurrency slot. */
  private runningIds = new Set<string>();
  private pending: Array<{ item: DownloadItem; params: StartDownloadParams }> = [];
  private activeJobs = new Map<
    string,
    {
      child: ChildProcessWithoutNullStreams;
      partPath: string;
      cancelled: boolean;
    }
  >();
  private throttleMap = new Map<string, number>();

  constructor() {
    this.loadPersistedDownloads();
    // Auto-delete sweep: shortly after launch, then hourly.
    setTimeout(() => void this.cleanupWatched(), 60_000).unref?.();
    setInterval(() => void this.cleanupWatched(), 60 * 60 * 1000).unref?.();
  }

  private loadPersistedDownloads(): void {
    try {
      const persisted = (appStore.get("download.history") as DownloadItem[]) || [];
      for (const item of persisted) {
        // Any item left as "downloading" when app closed is marked "error"
        if (item.status === "downloading" || item.status === "queued") {
          item.status = "error";
          item.error = "Interrupted by app exit";
        }
        this.downloads.set(item.id, item);
      }
    } catch {
      // best-effort
    }
  }

  private persistDownloads(): void {
    try {
      // Finished downloads are the offline library: keep them all. Trim only the
      // other entries (failed / cancelled) to the 50 most recent.
      const items = Array.from(this.downloads.values());
      const others = items.filter((d) => d.status !== "completed").slice(-50);
      const all = items.filter((d) => d.status === "completed" || others.includes(d));
      appStore.set("download.history", all);
    } catch {
      // best-effort
    }
  }

  public getSettings(): DownloadSettings {
    const defaultDir =
      (appStore.get("download.path") as string) || path.join(app.getPath("downloads"), "OpenAnime");
    const askLocation = (appStore.get("download.askLocation") as boolean) ?? false;
    const days = Number(appStore.get("download.autoDeleteAfterDays"));
    return {
      defaultDirectory: defaultDir,
      askLocation,
      autoDeleteWatched: (appStore.get("download.autoDeleteWatched") as boolean) ?? false,
      autoDeleteAfterDays: Number.isFinite(days) && days >= 0 ? Math.min(days, 365) : 7,
    };
  }

  public setSettings(settings: Partial<DownloadSettings>): DownloadSettings {
    if (settings.defaultDirectory !== undefined) {
      appStore.set("download.path", settings.defaultDirectory);
    }
    if (settings.askLocation !== undefined) {
      appStore.set("download.askLocation", settings.askLocation);
    }
    if (settings.autoDeleteWatched !== undefined) {
      appStore.set("download.autoDeleteWatched", Boolean(settings.autoDeleteWatched));
    }
    if (settings.autoDeleteAfterDays !== undefined) {
      const days = Math.max(
        0,
        Math.min(365, Math.round(Number(settings.autoDeleteAfterDays) || 0))
      );
      appStore.set("download.autoDeleteAfterDays", days);
    }
    const next = this.getSettings();
    if (settings.autoDeleteWatched || settings.autoDeleteAfterDays !== undefined) {
      void this.cleanupWatched();
    }
    return next;
  }

  // ---------------- storage manager ----------------

  /** Records that an episode was watched, on every finished download of it. */
  public markWatched(ref: WatchedEpisodeRef): void {
    if (!ref || !Number.isFinite(ref.episodeIndex)) return;
    const title = ref.showTitle?.trim().toLowerCase() || null;
    let changed = false;
    for (const item of this.downloads.values()) {
      if (item.status !== "completed" || item.watchedAt) continue;
      if (item.episodeIndex !== ref.episodeIndex) continue;
      const sameShow =
        (ref.showId && item.showId === ref.showId) ||
        // Older downloads have no show id, and pages may use different ids for
        // the same show: the title is the fallback.
        (title !== null && item.showTitle.trim().toLowerCase() === title);
      if (!sameShow) continue;
      item.watchedAt = Date.now();
      changed = true;
    }
    if (changed) {
      this.persistDownloads();
      void this.cleanupWatched();
    }
  }

  /**
   * Links finished downloads of a show that predate show ids (before 1.1.2) to
   * its AniList entry and stream source, so the offline player can update
   * Continue Watching and AniList. Only fills in what's missing.
   */
  public linkShow(showTitle: string, link: DownloadShowLink): number {
    if (typeof showTitle !== "string" || !link) return 0;
    if (!Number.isInteger(link.anilistId) || link.anilistId <= 0) return 0;
    if (link.history !== undefined && !isHistoryRef(link.history)) return 0;
    const title = showTitle.trim().toLowerCase();
    let linked = 0;
    for (const item of this.downloads.values()) {
      if (item.status !== "completed" || item.showTitle.trim().toLowerCase() !== title) continue;
      let changed = false;
      if (!item.anilistId) {
        item.anilistId = link.anilistId;
        item.showId ??= String(link.anilistId);
        changed = true;
      }
      if (!item.history && link.history) {
        item.history = {
          provider: link.history.provider,
          episode: {
            ...link.history.episode,
            index: item.episodeIndex,
            mode: item.mode,
            thumbnail: item.thumbnail ?? link.history.episode.thumbnail,
          },
        };
        changed = true;
      }
      if (changed) {
        linked += 1;
        this.broadcast(item);
      }
    }
    if (linked > 0) this.persistDownloads();
    return linked;
  }

  /** Deletes watched downloads older than the keep period, when auto-delete is on. */
  public async cleanupWatched(): Promise<void> {
    const { autoDeleteWatched, autoDeleteAfterDays } = this.getSettings();
    if (!autoDeleteWatched) return;
    const cutoff = Date.now() - autoDeleteAfterDays * 24 * 60 * 60 * 1000;
    const due = [...this.downloads.values()]
      .filter((d) => d.status === "completed" && d.watchedAt && d.watchedAt <= cutoff)
      .map((d) => d.id);
    if (due.length > 0) await this.deleteFiles(due);
  }

  /** Deletes the files of finished downloads and removes them from the library. */
  public async deleteFiles(ids: string[]): Promise<number> {
    let deleted = 0;
    for (const id of Array.isArray(ids) ? ids : []) {
      const item = this.downloads.get(id);
      if (!item || item.status === "downloading" || item.status === "queued") continue;
      try {
        await rm(item.savePath, { force: true });
      } catch {
        continue; // keep the entry if the file couldn't be removed
      }
      this.downloads.delete(id);
      deleted++;
    }
    if (deleted > 0) {
      this.persistDownloads();
      for (const win of BrowserWindow.getAllWindows()) {
        if (!win.isDestroyed()) win.webContents.send(DOWNLOAD_LIBRARY_CHANGED_EVENT);
      }
    }
    return deleted;
  }

  public async getStorageUsage(): Promise<DownloadStorageUsage> {
    const directory = this.getSettings().defaultDirectory;
    const byShow = new Map<string, DownloadStorageShow>();
    let usedBytes = 0;
    for (const item of this.downloads.values()) {
      if (item.status !== "completed") continue;
      let bytes = 0;
      try {
        bytes = (await stat(item.savePath)).size;
      } catch {
        continue; // file gone: not using space
      }
      usedBytes += bytes;
      const key = item.showTitle;
      const show = byShow.get(key) ?? {
        showTitle: key,
        bytes: 0,
        episodes: 0,
        watchedEpisodes: 0,
        ids: [],
        watchedIds: [],
      };
      show.bytes += bytes;
      show.episodes += 1;
      show.ids.push(item.id);
      if (item.watchedAt) {
        show.watchedEpisodes += 1;
        show.watchedIds.push(item.id);
      }
      byShow.set(key, show);
    }
    let freeBytes: number | null = null;
    let totalDiskBytes: number | null = null;
    try {
      await mkdir(directory, { recursive: true });
      const fsStats = await statfs(directory);
      freeBytes = fsStats.bavail * fsStats.bsize;
      totalDiskBytes = fsStats.blocks * fsStats.bsize;
    } catch {
      // unknown
    }
    return {
      directory,
      usedBytes,
      freeBytes,
      totalDiskBytes,
      shows: [...byShow.values()].sort((a, b) => b.bytes - a.bytes),
    };
  }

  public async selectDirectory(): Promise<string | null> {
    const win = BrowserWindow.getFocusedWindow();
    const result = await dialog.showOpenDialog(win ?? (undefined as unknown as BrowserWindow), {
      title: "Select Download Folder",
      properties: ["openDirectory", "createDirectory"],
      defaultPath: this.getSettings().defaultDirectory,
    });
    if (result.canceled || !result.filePaths.length) {
      return null;
    }
    const chosen = result.filePaths[0];
    this.setSettings({ defaultDirectory: chosen });
    return chosen;
  }

  public getAll(): DownloadItem[] {
    return Array.from(this.downloads.values()).sort((a, b) => b.createdAt - a.createdAt);
  }

  public clearDownloads(ids?: string[]): void {
    if (!ids || ids.length === 0) {
      // Clear completed, errored, or cancelled
      for (const [id, item] of this.downloads.entries()) {
        if (item.status !== "downloading" && item.status !== "queued") {
          this.downloads.delete(id);
        }
      }
    } else {
      for (const id of ids) {
        const item = this.downloads.get(id);
        if (item && item.status !== "downloading" && item.status !== "queued") {
          this.downloads.delete(id);
        }
      }
    }
    this.persistDownloads();
  }

  /** Paths come from the page: act only on files MUX itself downloaded. */
  /** A finished download by id (for the in-app player). */
  public getCompleted(id: string): DownloadItem | null {
    const item = this.downloads.get(id);
    return item && item.status === "completed" ? item : null;
  }

  private isKnownDownload(savePath: string | undefined): savePath is string {
    if (!savePath) return false;
    for (const item of this.downloads.values()) {
      if (item.savePath === savePath) return true;
    }
    return false;
  }

  public async openDownloadFolder(savePath?: string): Promise<void> {
    if (this.isKnownDownload(savePath) && existsSync(savePath)) {
      shell.showItemInFolder(savePath);
      return;
    }
    const folder = this.getSettings().defaultDirectory;
    await mkdir(folder, { recursive: true });
    await shell.openPath(folder);
  }

  public async openDownloadFile(savePath: string): Promise<boolean> {
    if (this.isKnownDownload(savePath) && existsSync(savePath)) {
      const err = await shell.openPath(savePath);
      return err === "";
    }
    return false;
  }

  private broadcast(item: DownloadItem): void {
    const now = Date.now();
    const last = this.throttleMap.get(item.id) || 0;
    const isTerminal =
      item.status === "completed" || item.status === "error" || item.status === "cancelled";

    if (!isTerminal && now - last < 300) {
      return;
    }
    this.throttleMap.set(item.id, now);

    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) {
        win.webContents.send(DOWNLOAD_PROGRESS_EVENT_CHANNEL, item);
      }
    }
  }

  public async startDownload(params: StartDownloadParams): Promise<DownloadItem | null> {
    // ffmpeg reads local files too: only ever hand it a web URL.
    if (!/^https?:\/\//i.test(String(params?.url ?? ""))) return null;
    const settings = this.getSettings();
    const destDir = settings.defaultDirectory;
    await mkdir(destDir, { recursive: true });

    const qualitySuffix = params.qualityLabel ? ` [${params.qualityLabel}]` : "";
    const rawBaseName = `${params.showTitle} - Episode ${params.episodeIndex} (${params.mode.toUpperCase()})${qualitySuffix}`;
    const baseName = sanitizeFilename(rawBaseName);

    let savePath = "";
    let fileName = "";

    if (params.customSavePath) {
      savePath = params.customSavePath;
      fileName = path.basename(savePath);
    } else if (!params.skipSaveDialog && (params.askLocation || settings.askLocation)) {
      const win = BrowserWindow.getFocusedWindow();
      const res = await dialog.showSaveDialog(win ?? (undefined as unknown as BrowserWindow), {
        title: "Save Episode",
        defaultPath: path.join(destDir, `${baseName}.mp4`),
        filters: [{ name: "MP4 Video", extensions: ["mp4"] }],
      });
      if (res.canceled || !res.filePath) {
        return null;
      }
      savePath = res.filePath;
      fileName = path.basename(savePath);
    } else {
      const unique = getUniqueSavePath(destDir, baseName, ".mp4");
      savePath = unique.savePath;
      fileName = unique.fileName;
    }

    const downloadId = `dl_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const downloadItem: DownloadItem = {
      id: downloadId,
      showId: typeof params.showId === "string" && params.showId ? params.showId : undefined,
      anilistId:
        Number.isInteger(params.anilistId) && Number(params.anilistId) > 0
          ? params.anilistId
          : undefined,
      history: isHistoryRef(params.history) ? params.history : undefined,
      showTitle: params.showTitle,
      episodeIndex: params.episodeIndex,
      mode: params.mode,
      qualityLabel: params.qualityLabel,
      thumbnail: params.thumbnail,
      fileName,
      savePath,
      status: "queued",
      progressPercent: 0,
      createdAt: Date.now(),
    };

    this.downloads.set(downloadId, downloadItem);
    this.pending.push({ item: downloadItem, params });
    this.persistDownloads();
    this.broadcast(downloadItem);
    this.pumpQueue();

    return downloadItem;
  }

  private nextStartAt = 0;
  private pumpTimer: ReturnType<typeof setTimeout> | null = null;

  /**
   * Starts queued downloads while concurrency slots are free, at most one per
   * START_GAP_MS (+ jitter). Waits with a timer instead of starting a burst.
   */
  private pumpQueue(): void {
    if (this.pumpTimer) return;
    while (this.runningIds.size < MAX_CONCURRENT_DOWNLOADS && this.pending.length > 0) {
      const wait = this.nextStartAt - Date.now();
      if (wait > 0) {
        this.pumpTimer = setTimeout(() => {
          this.pumpTimer = null;
          this.pumpQueue();
        }, wait);
        return;
      }
      const next = this.pending.shift();
      if (!next || next.item.status !== "queued") continue;
      this.nextStartAt = Date.now() + START_GAP_MS + Math.random() * START_JITTER_MS;
      this.runningIds.add(next.item.id);
      next.item.status = "downloading";
      this.persistDownloads();
      this.broadcast(next.item);
      void this.executeDownload(next.item, next.params);
    }
  }

  /** Frees a download's slot. Safe to call more than once per download. */
  private releaseSlot(id: string): void {
    if (this.runningIds.delete(id)) {
      this.pumpQueue();
    }
  }

  private async executeDownload(item: DownloadItem, params: StartDownloadParams): Promise<void> {
    const ffmpegPath = resolveFfmpegPath();
    if (!ffmpegPath) {
      item.status = "error";
      item.error = "FFmpeg is not installed or could not be found.";
      this.persistDownloads();
      this.broadcast(item);
      this.releaseSlot(item.id);
      return;
    }

    const partPath = `${item.savePath}.download.part`;

    let inputUrl = params.url;
    const isHls = isHlsPlaylistUrl(params.url);

    if (isHls) {
      inputUrl = buildLocalProxyInputUrl(params.url, params.referer, params.qualityVariant ?? null);
    }

    // Try to determine total duration in the background for progress calculation
    let totalSeconds = 0;
    try {
      if (isHls) {
        const probed = await Promise.race([
          probeDurationFromHlsPlaylist(inputUrl),
          new Promise<null>((r) => setTimeout(() => r(null), 4000)),
        ]);
        if (probed && probed > 0) {
          totalSeconds = probed;
          item.totalSeconds = probed;
        }
      }
    } catch {
      // non-fatal, progress will be estimated or show elapsed time
    }

    // Cancelled while probing: never spawn ffmpeg.
    if (item.status === "cancelled") {
      this.releaseSlot(item.id);
      return;
    }

    const ffmpegArgs: string[] = ["-hide_banner", "-loglevel", "error"];

    // Ride out network blips and back off on rate limits / server errors instead
    // of failing the whole episode (ffmpeg waits with growing delays, max 30s).
    ffmpegArgs.push(
      "-reconnect",
      "1",
      "-reconnect_streamed",
      "1",
      "-reconnect_on_network_error",
      "1",
      "-reconnect_on_http_error",
      "429,5xx",
      "-reconnect_delay_max",
      "30"
    );

    if (isHls) {
      ffmpegArgs.push(...getInputPermissiveHlsArgs());
    } else if (params.referer) {
      ffmpegArgs.push(
        "-headers",
        `Referer: ${params.referer}\r\nUser-Agent: ${getElectronUserAgent()}\r\n`
      );
    }

    ffmpegArgs.push(
      "-i",
      inputUrl,
      "-c",
      "copy",
      "-bsf:a",
      "aac_adtstoasc",
      "-movflags",
      "+faststart",
      "-progress",
      "pipe:1",
      "-nostats",
      "-y",
      // The temp name ends in ".download.part", so ffmpeg can't infer the container
      // from the extension ("Unable to find a suitable output format"). Name it.
      "-f",
      "mp4",
      partPath
    );

    const child = spawn(ffmpegPath, ffmpegArgs, {
      stdio: ["ignore", "pipe", "pipe"],
    });

    const job = { child, partPath, cancelled: false };
    this.activeJobs.set(item.id, job);

    let stderrBuf = "";

    child.stderr.on("data", (chunk) => {
      stderrBuf += String(chunk);
      if (stderrBuf.length > 4000) {
        stderrBuf = stderrBuf.slice(-4000);
      }
    });

    let stdoutBuf = "";
    child.stdout.on("data", (chunk) => {
      stdoutBuf += String(chunk);
      const lines = stdoutBuf.split("\n");
      stdoutBuf = lines.pop() ?? "";

      for (const line of lines) {
        const [key, rawVal] = line.trim().split("=");
        if (!key || !rawVal) continue;

        if (key === "out_time_us") {
          const us = parseInt(rawVal, 10);
          if (!isNaN(us) && us >= 0) {
            const currentSec = us / 1_000_000;
            item.currentSeconds = currentSec;
            if (totalSeconds > 0) {
              item.progressPercent = Math.min(
                99,
                Math.max(0, Math.round((currentSec / totalSeconds) * 100))
              );
            }
            this.broadcast(item);
          }
        } else if (key === "total_size") {
          const bytes = parseInt(rawVal, 10);
          if (!isNaN(bytes) && bytes >= 0) {
            item.downloadedBytes = bytes;
          }
        } else if (key === "speed") {
          item.speed = rawVal;
        } else if (key === "progress" && rawVal === "end") {
          item.progressPercent = 100;
        }
      }
    });

    child.on("error", (err) => {
      if (job.cancelled) return;
      this.activeJobs.delete(item.id);
      try {
        if (existsSync(partPath)) unlinkSync(partPath);
      } catch {
        // ignore
      }
      item.status = "error";
      item.error = err.message || "Failed to launch ffmpeg";
      this.persistDownloads();
      this.broadcast(item);
      this.releaseSlot(item.id);
    });

    child.on("close", (code) => {
      void (async () => {
        this.activeJobs.delete(item.id);
        // Free the slot first so the next queued episode starts while this one finalizes.
        this.releaseSlot(item.id);

        if (job.cancelled) {
          try {
            if (existsSync(partPath)) unlinkSync(partPath);
          } catch {
            // ignore
          }
          item.status = "cancelled";
          this.persistDownloads();
          this.broadcast(item);
          return;
        }

        if (code === 0 && existsSync(partPath)) {
          try {
            await rename(partPath, item.savePath);
            item.status = "completed";
            item.progressPercent = 100;
            item.completedAt = Date.now();
            this.persistDownloads();
            this.broadcast(item);

            try {
              if (Notification.isSupported()) {
                new Notification({
                  title: "Download Complete",
                  body: `${item.showTitle} - Episode ${item.episodeIndex}`,
                }).show();
              }
            } catch {
              // notification best-effort
            }
          } catch (renameErr) {
            item.status = "error";
            item.error =
              renameErr instanceof Error ? renameErr.message : "Failed to finalize downloaded file";
            this.persistDownloads();
            this.broadcast(item);
          }
        } else {
          try {
            if (existsSync(partPath)) unlinkSync(partPath);
          } catch {
            // ignore
          }
          item.status = "error";
          item.error = stderrBuf.trim() || `Download process exited with code ${code}`;
          this.persistDownloads();
          this.broadcast(item);
        }
      })();
    });
  }

  public cancelDownload(id: string): boolean {
    const job = this.activeJobs.get(id);
    const item = this.downloads.get(id);
    if (!item) return false;

    this.pending = this.pending.filter((p) => p.item.id !== id);

    if (job) {
      job.cancelled = true;
      try {
        job.child.kill("SIGKILL");
      } catch {
        // ignore
      }
      this.activeJobs.delete(id);
    }

    item.status = "cancelled";
    this.persistDownloads();
    this.broadcast(item);
    return true;
  }
}

export const downloadManager = new DownloadManager();
