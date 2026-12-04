import { ipcMain } from "electron";

import type { MalSyncInput } from "@/shared/mal-types";

import { connectMal, disconnectMal, getMalStatus, syncMalProgress } from "./mal-api";
import {
  MAL_CONNECT_CHANNEL,
  MAL_DISCONNECT_CHANNEL,
  MAL_STATUS_CHANNEL,
  MAL_SYNC_PROGRESS_CHANNEL,
} from "./mal-channels";

export function addMalListeners() {
  ipcMain.handle(MAL_STATUS_CHANNEL, () => getMalStatus());
  ipcMain.handle(MAL_CONNECT_CHANNEL, () => connectMal());
  ipcMain.handle(MAL_DISCONNECT_CHANNEL, () => disconnectMal());
  ipcMain.handle(MAL_SYNC_PROGRESS_CHANNEL, (_event, input: MalSyncInput) =>
    input && typeof input === "object" ? syncMalProgress(input) : undefined
  );
}
