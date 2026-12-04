import { contextBridge, ipcRenderer } from "electron";

import type { MalStatus, MalSyncInput } from "@/shared/mal-types";

import {
  MAL_CONNECT_CHANNEL,
  MAL_DISCONNECT_CHANNEL,
  MAL_STATUS_CHANNEL,
  MAL_SYNC_PROGRESS_CHANNEL,
} from "./mal-channels";

export function exposeMalContext() {
  contextBridge.exposeInMainWorld("mal", {
    getStatus: () => ipcRenderer.invoke(MAL_STATUS_CHANNEL) as Promise<MalStatus>,
    connect: () => ipcRenderer.invoke(MAL_CONNECT_CHANNEL) as Promise<MalStatus>,
    disconnect: () => ipcRenderer.invoke(MAL_DISCONNECT_CHANNEL) as Promise<MalStatus>,
    syncProgress: (input: MalSyncInput) =>
      ipcRenderer.invoke(MAL_SYNC_PROGRESS_CHANNEL, input) as Promise<void>,
  });
}
