import { BrowserWindow, ipcMain } from "electron";

import { isMiniPlayer, setMiniPlayer } from "@/main/mini-player";

import {
  WINDOW_CLOSE_CHANNEL,
  WINDOW_IS_MAXIMIZED_CHANNEL,
  WINDOW_IS_MINI_PLAYER_CHANNEL,
  WINDOW_MINIMIZE_CHANNEL,
  WINDOW_SET_MINI_PLAYER_CHANNEL,
  WINDOW_TOGGLE_MAXIMIZE_CHANNEL,
} from "./window-channels";

export function addWindowEventListeners() {
  ipcMain.handle(WINDOW_MINIMIZE_CHANNEL, (event) => {
    BrowserWindow.fromWebContents(event.sender)?.minimize();
  });

  ipcMain.handle(WINDOW_CLOSE_CHANNEL, (event) => {
    BrowserWindow.fromWebContents(event.sender)?.close();
  });

  ipcMain.handle(WINDOW_TOGGLE_MAXIMIZE_CHANNEL, (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win) return false;

    if (win.isMaximized()) win.unmaximize();
    else win.maximize();

    return win.isMaximized();
  });

  ipcMain.handle(WINDOW_IS_MAXIMIZED_CHANNEL, (event) => {
    return BrowserWindow.fromWebContents(event.sender)?.isMaximized() ?? false;
  });

  ipcMain.handle(WINDOW_SET_MINI_PLAYER_CHANNEL, async (event, on: unknown) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win || typeof on !== "boolean") return false;
    return setMiniPlayer(win, on);
  });

  ipcMain.handle(WINDOW_IS_MINI_PLAYER_CHANNEL, (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    return win ? isMiniPlayer(win) : false;
  });
}

