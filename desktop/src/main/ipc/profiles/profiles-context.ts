import { contextBridge, ipcRenderer } from "electron";

import type { ProfileActionResult, ProfilesState } from "@/shared/profile-types";

import {
  PROFILES_CREATE_CHANNEL,
  PROFILES_GET_CHANNEL,
  PROFILES_REMOVE_CHANNEL,
  PROFILES_RENAME_CHANNEL,
  PROFILES_SET_KIDS_CHANNEL,
  PROFILES_SET_PIN_CHANNEL,
  PROFILES_SWITCH_CHANNEL,
  PROFILES_UNLOCK_CHANNEL,
} from "./profiles-channels";

export function exposeProfilesContext() {
  contextBridge.exposeInMainWorld("profiles", {
    get: () => ipcRenderer.invoke(PROFILES_GET_CHANNEL) as Promise<ProfilesState>,
    create: (name: string, color?: string) =>
      ipcRenderer.invoke(PROFILES_CREATE_CHANNEL, name, color) as Promise<ProfilesState>,
    rename: (id: string, name: string) =>
      ipcRenderer.invoke(PROFILES_RENAME_CHANNEL, id, name) as Promise<ProfilesState>,
    remove: (id: string, pin?: string) =>
      ipcRenderer.invoke(PROFILES_REMOVE_CHANNEL, id, pin) as Promise<ProfileActionResult>,
    switchTo: (id: string, pin?: string) =>
      ipcRenderer.invoke(PROFILES_SWITCH_CHANNEL, id, pin) as Promise<ProfileActionResult>,
    unlock: (pin: string) =>
      ipcRenderer.invoke(PROFILES_UNLOCK_CHANNEL, pin) as Promise<ProfileActionResult>,
    setPin: (id: string, pin: string | null, currentPin?: string) =>
      ipcRenderer.invoke(
        PROFILES_SET_PIN_CHANNEL,
        id,
        pin,
        currentPin
      ) as Promise<ProfileActionResult>,
    setKids: (id: string, kids: boolean) =>
      ipcRenderer.invoke(PROFILES_SET_KIDS_CHANNEL, id, kids) as Promise<ProfileActionResult>,
  });
}
