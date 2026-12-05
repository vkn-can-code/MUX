import { contextBridge, ipcRenderer } from "electron";

import {
  WINDOW_CLOSE_CHANNEL,
  WINDOW_IS_MAXIMIZED_CHANNEL,
  WINDOW_IS_MINI_PLAYER_CHANNEL,
  WINDOW_MINIMIZE_CHANNEL,
  WINDOW_SET_MINI_PLAYER_CHANNEL,
  WINDOW_TOGGLE_MAXIMIZE_CHANNEL,
} from "./window-channels";

// Kept in step with MINI_PLAYER_CHANGED_CHANNEL in src/main/mini-player.ts (the
// preload can't import main-process modules that pull in electron-store).
const MINI_PLAYER_CHANGED_CHANNEL = "window:mini-player-changed";

export function exposeWindowControls() {
  contextBridge.exposeInMainWorld("windowControls", {
    minimize: () => ipcRenderer.invoke(WINDOW_MINIMIZE_CHANNEL) as Promise<void>,
    close: () => ipcRenderer.invoke(WINDOW_CLOSE_CHANNEL) as Promise<void>,
    toggleMaximize: () => ipcRenderer.invoke(WINDOW_TOGGLE_MAXIMIZE_CHANNEL) as Promise<boolean>,
    isMaximized: () => ipcRenderer.invoke(WINDOW_IS_MAXIMIZED_CHANNEL) as Promise<boolean>,
    setMiniPlayer: (on: boolean) =>
      ipcRenderer.invoke(WINDOW_SET_MINI_PLAYER_CHANNEL, on) as Promise<boolean>,
    isMiniPlayer: () => ipcRenderer.invoke(WINDOW_IS_MINI_PLAYER_CHANNEL) as Promise<boolean>,
    onMiniPlayerChange: (callback: (on: boolean) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, on: boolean) => callback(on);
      ipcRenderer.on(MINI_PLAYER_CHANGED_CHANNEL, listener);
      return () => {
        ipcRenderer.removeListener(MINI_PLAYER_CHANGED_CHANNEL, listener);
      };
    },
  });
}

