import { BrowserWindow, app, nativeTheme } from "electron";
// @ts-expect-error no types
import started from "electron-squirrel-startup";
import path from "path";

import {
  handleDownloadMediaProtocol,
  registerDownloadMediaScheme,
} from "@/main/download-media-protocol";
import { initElectronUserAgent } from "@/main/electron-user-agent";
import { APP_PROTOCOL, completeAniListOAuthFromDeepLink } from "@/main/ipc/anilist/anilist-oauth";
import { registerListeners } from "@/main/ipc/listeners";
import { showKeychainNoticeIfNeeded } from "@/main/keychain-notice";
import { initLogger } from "@/main/logger";
import { rememberMiniBoundsOnClose } from "@/main/mini-player";
import { startBackgroundJobs } from "@/main/offline-mode";
import { isAppShuttingDown, shutdownBackgroundResources } from "@/main/shutdown";
import { startStreamProxy } from "@/main/stream-proxy";

initLogger();

/**
 * Chromium features this single-window app never uses:
 * - SpareRendererForSitePerProcess: keeps an extra renderer process pre-spawned
 *   for faster navigations (~40-60 MB idle, and we never open new windows).
 * - MediaRouter / DialMediaRouteProvider: Chromecast discovery and its network polling.
 * Must run before the app is ready.
 */
app.commandLine.appendSwitch(
  "disable-features",
  "SpareRendererForSitePerProcess,MediaRouter,DialMediaRouteProvider"
);

if (started) {
  app.quit();
}

const hasSingleInstanceLock = app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) {
  app.quit();
}

function protocolPrefix() {
  return `${APP_PROTOCOL}://`;
}

function findDeepLinkArg(argv: string[]): string | undefined {
  return argv.find((arg) => arg.startsWith(protocolPrefix()));
}

function registerAppProtocol() {
  if (process.defaultApp && process.argv.length >= 2) {
    app.setAsDefaultProtocolClient(APP_PROTOCOL, process.execPath, [path.resolve(process.argv[1])]);
    return;
  }
  app.setAsDefaultProtocolClient(APP_PROTOCOL);
}

const createWindow = () => {
  // Dark until the renderer applies a saved light or system preference.
  nativeTheme.themeSource = "dark";

  // Create the browser window.
  const mainWindow = new BrowserWindow({
    width: 1320,
    height: 800,
    // Below 768px the sidebar switches to a hidden mobile drawer with no way to open it.
    minWidth: 900,
    minHeight: 600,
    backgroundColor: "#0A0A0A", // MUX Ink: launch matches the dark theme
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      // The UI reaches the backend only through the preload bridge. Without Node in
      // the page, each renderer skips loading the Node runtime, and a compromised
      // page can't touch the filesystem.
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      // Keep the preload behaving as before (it was unsandboxed via nodeIntegration).
      sandbox: false,
      backgroundThrottling: true,
      devTools: !app.isPackaged,
      spellcheck: false,
    },
    titleBarStyle: process.platform === "darwin" ? "hiddenInset" : "hidden",
    trafficLightPosition: process.platform === "darwin" ? { x: 16, y: 16 } : undefined,
  });

  // The window only ever shows MUX itself. External links go through the urlOpener
  // bridge (with its allowlist); no new windows, and nothing may navigate this window
  // (and its backend bridge) to another page.
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  mainWindow.webContents.on("will-navigate", (event, url) => {
    const appUrl = MAIN_WINDOW_VITE_DEV_SERVER_URL ?? "file://";
    if (!url.startsWith(appUrl)) event.preventDefault();
  });

  // and load the index.html of the app.
  if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
    void mainWindow.loadURL(MAIN_WINDOW_VITE_DEV_SERVER_URL);
  } else {
    void mainWindow.loadFile(
      path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`)
    );
  }

  if (!app.isPackaged) {
    mainWindow.webContents.openDevTools();
  }

  rememberMiniBoundsOnClose(mainWindow);
  mainWindow.on("closed", () => {
    shutdownBackgroundResources();
    app.quit();
  });
};

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
// Some APIs can only be used after this event occurs.
// Downloaded episodes play in MUX's player through mux-media:// (before ready).
registerDownloadMediaScheme();

app.on("ready", () => {
  // Before any window or session: macOS asks for the Keychain as soon as one exists,
  // so the explanation has to come first.
  void showKeychainNoticeIfNeeded().finally(startApp);
});

/** False while the Keychain explainer is open: no window may exist before it closes. */
let appStarted = false;

function startApp() {
  appStarted = true;
  initElectronUserAgent();
  registerAppProtocol();
  handleDownloadMediaProtocol();
  registerListeners();
  void startStreamProxy().then(() => {
    createWindow();
    // Update checks (launch, hourly, on focus) and new-episode alerts, unless offline mode is on.
    startBackgroundJobs();
    const initialDeepLink = findDeepLinkArg(process.argv);
    if (initialDeepLink) {
      completeAniListOAuthFromDeepLink(initialDeepLink);
    }
  });
}

// Hidden scraper windows load third-party pages: they may never open new windows,
// and may only navigate to web addresses. (MUX's own window has stricter rules,
// set in createWindow.)
app.on("web-contents-created", (_event, contents) => {
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
  contents.on("will-navigate", (event, url) => {
    const appUrl = MAIN_WINDOW_VITE_DEV_SERVER_URL ?? "file://";
    if (url.startsWith(appUrl)) return;
    if (!/^https?:\/\//i.test(url)) event.preventDefault();
  });
});

// Hidden provider windows are destroyed on shutdown so this event can fire
// after the user closes the visible window. We quit on all platforms.
app.on("window-all-closed", () => {
  shutdownBackgroundResources();
  app.quit();
});

app.on("before-quit", () => {
  shutdownBackgroundResources();
});

app.on("activate", () => {
  // On OS X it's common to re-create a window in the app when the
  // dock icon is clicked and there are no other windows open.
  if (isAppShuttingDown() || !appStarted) return;
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});

// In this file you can include the rest of your app's specific main process
// code. You can also put them in separate files and import them here.
