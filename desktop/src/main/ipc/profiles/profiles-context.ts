import { contextBridge, ipcRenderer } from "electron";

import type { ProfilesState } from "@/shared/profile-types";

import {
  PROFILES_CREATE_CHANNEL,
  PROFILES_GET_CHANNEL,
  PROFILES_REMOVE_CHANNEL,
  PROFILES_RENAME_CHANNEL,
  PROFILES_SWITCH_CHANNEL,
} from "./profiles-channels";

export function exposeProfilesContext() {
  contextBridge.exposeInMainWorld("profiles", {
    get: () => ipcRenderer.invoke(PROFILES_GET_CHANNEL) as Promise<ProfilesState>,
    create: (name: string, color?: string) =>
      ipcRenderer.invoke(PROFILES_CREATE_CHANNEL, name, color) as Promise<ProfilesState>,
    rename: (id: string, name: string) =>
      ipcRenderer.invoke(PROFILES_RENAME_CHANNEL, id, name) as Promise<ProfilesState>,
    remove: (id: string) =>
      ipcRenderer.invoke(PROFILES_REMOVE_CHANNEL, id) as Promise<ProfilesState>,
    switchTo: (id: string) => ipcRenderer.invoke(PROFILES_SWITCH_CHANNEL, id) as Promise<void>,
  });
}
