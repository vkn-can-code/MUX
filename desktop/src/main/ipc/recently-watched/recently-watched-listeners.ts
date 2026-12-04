import { BrowserWindow, app, dialog, ipcMain } from "electron";
import fs from "fs";
import path from "path";

import { isIncognitoEnabled } from "@/main/ipc/privacy/privacy-store";
import { historyFileName } from "@/main/profile-store";
import type { HistoryEntry, HistoryTransferResult } from "@/shared/types";

import {
  RECENTLY_WATCHED_CLEAR_CHANNEL,
  RECENTLY_WATCHED_EXPORT_CHANNEL,
  RECENTLY_WATCHED_IMPORT_CHANNEL,
  RECENTLY_WATCHED_READ_CHANNEL,
  RECENTLY_WATCHED_REMOVE_CHANNEL,
  RECENTLY_WATCHED_UPSERT_CHANNEL,
  RECENTLY_WATCHED_UPSERT_SYNC_CHANNEL,
} from "./recently-watched-channels";

/** Each profile has its own history file (see profile-store.ts). */
function getFilePath(): string {
  return path.join(app.getPath("userData"), historyFileName());
}

function isValidHistoryEntry(x: unknown): x is HistoryEntry {
  if (!x || typeof x !== "object") return false;
  const e = x as Record<string, unknown>;
  if (typeof e.id !== "string") return false;
  if (typeof e.provider !== "string") return false;
  if (typeof e.currentDurationMs !== "number" || !Number.isFinite(e.currentDurationMs))
    return false;
  if (typeof e.totalDurationMs !== "number" || !Number.isFinite(e.totalDurationMs)) return false;
  if (typeof e.timestamp !== "number" || !Number.isFinite(e.timestamp)) return false;
  const ep = e.episode;
  if (!ep || typeof ep !== "object") return false;
  const epObj = ep as Record<string, unknown>;
  if (epObj.id != null && typeof epObj.id !== "string") return false;
  if (typeof epObj.providerId !== "string") return false;
  if (typeof epObj.index !== "number" || !Number.isFinite(epObj.index)) return false;
  if (epObj.mode !== "sub" && epObj.mode !== "dub") return false;
  if (epObj.thumbnail !== null && typeof epObj.thumbnail !== "string") return false;
  const title = epObj.title;
  if (!title || typeof title !== "object") return false;
  return true;
}

async function readAllEntries(filePath: string): Promise<HistoryEntry[]> {
  try {
    const raw = await fs.promises.readFile(filePath, "utf-8");
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isValidHistoryEntry);
  } catch (err: unknown) {
    const code =
      err && typeof err === "object" && "code" in err ? (err as { code?: string }).code : undefined;
    if (code === "ENOENT") return [];
    return [];
  }
}

async function writeAllEntries(filePath: string, entries: HistoryEntry[]): Promise<void> {
  await fs.promises.writeFile(filePath, JSON.stringify(entries), "utf-8");
}

async function upsertEntryAsync(entry: HistoryEntry): Promise<void> {
  const filePath = getFilePath();
  const existing = await readAllEntries(filePath);
  const next = existing.filter((e) => e.id !== entry.id);
  next.push(entry);
  await writeAllEntries(filePath, next);
}

function upsertEntrySync(entry: HistoryEntry): void {
  const filePath = getFilePath();
  let existing: HistoryEntry[] = [];
  try {
    const raw = fs.readFileSync(filePath, "utf-8");
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      existing = parsed.filter(isValidHistoryEntry);
    }
  } catch {
    existing = [];
  }
  const next = existing.filter((e) => e.id !== entry.id);
  next.push(entry);
  fs.writeFileSync(filePath, JSON.stringify(next), "utf-8");
}

const EXPORT_FORMAT = "openanime-watch-history";
const EXPORT_VERSION = 1;

interface HistoryExportFile {
  format: typeof EXPORT_FORMAT;
  version: number;
  exportedAt: string;
  entries: HistoryEntry[];
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

async function exportHistoryToFile(window: BrowserWindow | null): Promise<HistoryTransferResult> {
  const date = new Date().toISOString().slice(0, 10);
  const options: Electron.SaveDialogOptions = {
    title: "Export watch history",
    defaultPath: path.join(app.getPath("documents"), `openanime-history-${date}.json`),
    filters: [{ name: "JSON", extensions: ["json"] }],
  };
  const { canceled, filePath } = window
    ? await dialog.showSaveDialog(window, options)
    : await dialog.showSaveDialog(options);
  if (canceled || !filePath) return { status: "cancelled" };

  try {
    const entries = await readAllEntries(getFilePath());
    const payload: HistoryExportFile = {
      format: EXPORT_FORMAT,
      version: EXPORT_VERSION,
      exportedAt: new Date().toISOString(),
      entries,
    };
    await fs.promises.writeFile(filePath, JSON.stringify(payload, null, 2), "utf-8");
    return { status: "ok", count: entries.length, filePath };
  } catch (err) {
    return { status: "error", message: errorMessage(err) };
  }
}

async function importHistoryFromFile(window: BrowserWindow | null): Promise<HistoryTransferResult> {
  const options: Electron.OpenDialogOptions = {
    title: "Import watch history",
    properties: ["openFile"],
    filters: [{ name: "JSON", extensions: ["json"] }],
  };
  const { canceled, filePaths } = window
    ? await dialog.showOpenDialog(window, options)
    : await dialog.showOpenDialog(options);
  const filePath = filePaths[0];
  if (canceled || !filePath) return { status: "cancelled" };

  try {
    const parsed: unknown = JSON.parse(await fs.promises.readFile(filePath, "utf-8"));
    // Accept the export envelope, or a bare array (the raw watch-history.json file).
    const rawEntries = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === "object" && Array.isArray((parsed as HistoryExportFile).entries)
        ? (parsed as HistoryExportFile).entries
        : null;
    if (!rawEntries) {
      return { status: "error", message: "This file is not a MUX watch history export." };
    }
    const imported = rawEntries.filter(isValidHistoryEntry);

    const historyPath = getFilePath();
    const byId = new Map<string, HistoryEntry>();
    for (const entry of await readAllEntries(historyPath)) byId.set(entry.id, entry);
    for (const entry of imported) {
      const existing = byId.get(entry.id);
      if (!existing || entry.timestamp > existing.timestamp) byId.set(entry.id, entry);
    }
    await writeAllEntries(historyPath, [...byId.values()]);
    return { status: "ok", count: imported.length, filePath };
  } catch (err) {
    return { status: "error", message: errorMessage(err) };
  }
}

export function addRecentlyWatchedListeners() {
  ipcMain.handle(RECENTLY_WATCHED_EXPORT_CHANNEL, (event) =>
    exportHistoryToFile(BrowserWindow.fromWebContents(event.sender))
  );
  ipcMain.handle(RECENTLY_WATCHED_IMPORT_CHANNEL, (event) =>
    importHistoryFromFile(BrowserWindow.fromWebContents(event.sender))
  );

  ipcMain.handle(RECENTLY_WATCHED_UPSERT_CHANNEL, async (_event, entry: unknown): Promise<void> => {
    if (isIncognitoEnabled()) return;
    if (!isValidHistoryEntry(entry)) return;
    try {
      await upsertEntryAsync(entry);
    } catch {
      // Ignore write errors (e.g. disk full)
    }
  });
  ipcMain.on(RECENTLY_WATCHED_UPSERT_SYNC_CHANNEL, (event, entry: unknown): void => {
    if (isIncognitoEnabled() || !isValidHistoryEntry(entry)) {
      event.returnValue = undefined;
      return;
    }
    try {
      upsertEntrySync(entry);
    } catch {
      // Ignore write errors (e.g. disk full)
    }
    event.returnValue = undefined;
  });

  ipcMain.handle(RECENTLY_WATCHED_READ_CHANNEL, async (): Promise<HistoryEntry[]> => {
    const filePath = getFilePath();
    try {
      return await readAllEntries(filePath);
    } catch {
      return [];
    }
  });

  ipcMain.handle(RECENTLY_WATCHED_CLEAR_CHANNEL, async (): Promise<void> => {
    const filePath = getFilePath();
    try {
      await fs.promises.writeFile(filePath, "[]", "utf-8");
    } catch {
      // Ignore write errors
    }
  });

  ipcMain.handle(RECENTLY_WATCHED_REMOVE_CHANNEL, async (_event, id: unknown): Promise<void> => {
    if (typeof id !== "string" || id.length === 0) return;
    const filePath = getFilePath();
    try {
      const existing = await readAllEntries(filePath);
      const next = existing.filter((e) => e.id !== id);
      if (next.length === existing.length) return;
      await writeAllEntries(filePath, next);
    } catch {
      // Ignore write errors
    }
  });
}
