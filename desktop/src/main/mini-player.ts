import { BrowserWindow, type Rectangle, screen } from "electron";

import { appStore } from "@/main/store";

/**
 * Mini player: the main window itself shrinks to a small always-on-top 16:9
 * video window, so playback carries on without reloading. Leaving it restores
 * the previous size, position and maximized state. Where you drag the mini
 * window is remembered for next time.
 */

const MINI_BOUNDS_KEY = "miniPlayer.bounds";
const DEFAULT_SIZE = { width: 480, height: 270 };
const MINI_MIN = { width: 320, height: 180 };
/** Same as the main window's minimum in main.ts. */
const NORMAL_MIN = { width: 900, height: 600 };
const EDGE_GAP = 24;

interface SavedState {
  bounds: Rectangle;
  maximized: boolean;
}

const saved = new WeakMap<BrowserWindow, SavedState>();
export const MINI_PLAYER_CHANGED_CHANNEL = "window:mini-player-changed";

export function isMiniPlayer(win: BrowserWindow): boolean {
  return saved.has(win);
}

function onScreen(bounds: Rectangle): boolean {
  return screen.getAllDisplays().some(({ workArea: a }) => {
    const overlapX = Math.min(a.x + a.width, bounds.x + bounds.width) - Math.max(a.x, bounds.x);
    const overlapY = Math.min(a.y + a.height, bounds.y + bounds.height) - Math.max(a.y, bounds.y);
    // Enough of it visible to grab and move.
    return overlapX >= 80 && overlapY >= 60;
  });
}

function miniBounds(near: Rectangle): Rectangle {
  const remembered = appStore.get(MINI_BOUNDS_KEY) as Rectangle | undefined;
  if (
    remembered &&
    [remembered.x, remembered.y, remembered.width, remembered.height].every(Number.isFinite) &&
    remembered.width >= MINI_MIN.width &&
    onScreen(remembered)
  ) {
    return remembered;
  }
  // Bottom-right corner of the screen the window is on.
  const area = screen.getDisplayMatching(near).workArea;
  return {
    x: area.x + area.width - DEFAULT_SIZE.width - EDGE_GAP,
    y: area.y + area.height - DEFAULT_SIZE.height - EDGE_GAP,
    ...DEFAULT_SIZE,
  };
}

function leaveFullScreen(win: BrowserWindow): Promise<void> {
  if (!win.isFullScreen()) return Promise.resolve();
  return new Promise((resolve) => {
    win.once("leave-full-screen", () => resolve());
    win.setFullScreen(false);
  });
}

export async function setMiniPlayer(win: BrowserWindow, on: boolean): Promise<boolean> {
  if (on === isMiniPlayer(win)) return on;

  if (on) {
    await leaveFullScreen(win);
    const maximized = win.isMaximized();
    if (maximized) win.unmaximize();
    const bounds = win.getBounds();
    saved.set(win, { bounds, maximized });

    win.setMinimumSize(MINI_MIN.width, MINI_MIN.height);
    win.setBounds(miniBounds(bounds));
    win.setAspectRatio(16 / 9);
    win.setAlwaysOnTop(true, "floating");
    win.setVisibleOnAllWorkspaces(true, {
      visibleOnFullScreen: true,
      // Keeps the Dock icon on macOS.
      skipTransformProcessType: true,
    });
    if (process.platform === "darwin") win.setWindowButtonVisibility(false);
  } else {
    const state = saved.get(win);
    appStore.set(MINI_BOUNDS_KEY, win.getBounds());
    saved.delete(win);

    win.setAspectRatio(0);
    win.setAlwaysOnTop(false);
    win.setVisibleOnAllWorkspaces(false, { skipTransformProcessType: true });
    if (process.platform === "darwin") win.setWindowButtonVisibility(true);
    win.setMinimumSize(NORMAL_MIN.width, NORMAL_MIN.height);
    if (state) {
      win.setBounds(state.bounds);
      if (state.maximized) win.maximize();
    }
  }

  win.webContents.send(MINI_PLAYER_CHANGED_CHANNEL, on);
  return on;
}

/** Remembers where the mini window was when the app quits from it. */
export function rememberMiniBoundsOnClose(win: BrowserWindow): void {
  win.on("close", () => {
    if (isMiniPlayer(win)) appStore.set(MINI_BOUNDS_KEY, win.getBounds());
  });
}
