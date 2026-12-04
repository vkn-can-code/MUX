import { BrowserWindow, app, autoUpdater, shell } from "electron";
import { execFile, spawn } from "node:child_process";
import { createWriteStream } from "node:fs";
import {
  access,
  constants,
  mkdir,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";
import { coerce, gt, valid } from "semver";

import { getElectronUserAgent } from "@/main/electron-user-agent";
import { log } from "@/main/logger";
import { verifyUpdateFile } from "@/main/update-signature";
import type { UpdaterState } from "@/shared/app-update-types";

/**
 * In-app updates from GitHub Releases.
 *
 * - Checks the latest (non-prerelease) GitHub release on every launch, every hour, and
 *   when the window regains focus after 15 minutes, so a new release shows up soon.
 * - Every update file is signed with the owner's Ed25519 key (see update-signature.ts).
 *   MUX downloads the files itself, verifies each signature, and refuses to install
 *   anything missing a valid one.
 * - Windows: the verified RELEASES/.nupkg go into a local folder that Squirrel.Windows
 *   (Electron's autoUpdater) installs from. Windows ARM uses its own -arm64 files.
 * - macOS: Electron's autoUpdater requires a signed app, which Openanime isn't, so
 *   we download the release .zip, unpack it with ditto, and after quitting a small
 *   script swaps the new bundle in (with rollback) and relaunches. Files downloaded
 *   by the app carry no quarantine flag, so Gatekeeper doesn't block the new build.
 * - Linux / unsupported cases: fall back to opening the release page.
 */

const GITHUB_REPO = "vkn-can-code/MUX";
const CHECK_INTERVAL_MS = 60 * 60 * 1000;
/** Switching back to MUX re-checks when the last check is older than this. */
const FOCUS_RECHECK_AFTER_MS = 15 * 60 * 1000;
/** Every launch checks, a moment after the window has loaded so startup stays fast. */
const FIRST_CHECK_DELAY_MS = 3 * 1000;
export const UPDATER_STATE_EVENT = "updater:state";

const execFileAsync = promisify(execFile);

interface ReleaseAsset {
  name: string;
  browser_download_url: string;
  size: number;
}

interface LatestRelease {
  version: string;
  tag: string;
  url: string;
  notes: string;
  publishedAt: string | null;
  assets: ReleaseAsset[];
}

let state: UpdaterState = { status: "idle", currentVersion: app.getVersion() };
let latest: LatestRelease | null = null;
/** macOS: path of the unpacked, verified new .app waiting to be swapped in. */
let stagedAppPath: string | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
let firstTimer: ReturnType<typeof setTimeout> | null = null;
let windowsListenersAdded = false;
let lastCheckStartedAt = 0;

function setState(next: Partial<UpdaterState> & { status: UpdaterState["status"] }): void {
  state = { currentVersion: app.getVersion(), ...next } as UpdaterState;
  // Progress ticks would flood the log; everything else is worth a line.
  if (state.status !== "downloading" || state.percent === 0) {
    const { status, ...rest } = state;
    if (status === "error") log.warn("[updater]", status, rest);
    else log.info("[updater]", status, rest);
  }
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(UPDATER_STATE_EVENT, state);
  }
}

export function getUpdaterState(): UpdaterState {
  return state;
}

/** Plain-text summary of the release notes (GitHub bodies are markdown). */
function summarizeNotes(body: string): string {
  return body
    .replace(/\r/g, "")
    .replace(/^#+\s*/gm, "")
    .replace(/\*\*|__|`/g, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .trim()
    .slice(0, 600);
}

/**
 * Latest version without the GitHub API: the public /releases/latest page
 * redirects to /releases/tag/<tag>. The API allows only 60 unauthenticated
 * requests per hour per network (shared with the issues pages), which surfaced
 * as "GitHub returned 403"; the redirect isn't subject to that limit.
 */
async function fetchLatestTag(): Promise<string> {
  const res = await fetch(`https://github.com/${GITHUB_REPO}/releases/latest`, {
    headers: { "User-Agent": getElectronUserAgent() },
    redirect: "manual",
  });
  const location = res.headers.get("location") ?? "";
  const match = /\/releases\/tag\/([^/?#]+)/.exec(location);
  if (match?.[1]) return decodeURIComponent(match[1]);
  if (res.status === 404) throw new Error("No releases published yet.");
  throw new Error(`Couldn't read the latest release from GitHub (${res.status}).`);
}

/** Release notes are a nice-to-have: one API call, only when an update exists. */
async function fetchReleaseNotes(tag: string): Promise<string> {
  try {
    const res = await fetch(
      `https://api.github.com/repos/${GITHUB_REPO}/releases/tags/${encodeURIComponent(tag)}`,
      {
        headers: { "User-Agent": getElectronUserAgent(), Accept: "application/vnd.github+json" },
        signal: AbortSignal.timeout(8000),
      }
    );
    if (!res.ok) return "";
    const data = (await res.json()) as { body?: string | null };
    return summarizeNotes(data.body ?? "");
  } catch {
    return "";
  }
}

/** Size of a release file via a HEAD request (follows GitHub's redirect to storage). */
async function fetchAssetSize(url: string): Promise<number> {
  try {
    const res = await fetch(url, {
      method: "HEAD",
      headers: { "User-Agent": getElectronUserAgent() },
      signal: AbortSignal.timeout(8000),
    });
    return res.ok ? Number(res.headers.get("content-length")) || 0 : 0;
  } catch {
    return 0;
  }
}

async function fetchLatestRelease(): Promise<LatestRelease> {
  const tag = await fetchLatestTag();
  const version = tag.replace(/^v/i, "");
  if (!version) throw new Error("Latest release has no version tag");
  // Installers have fixed names (see forge.config.ts), so the Mac download URL
  // can be built without listing the release's assets.
  const arch = process.arch === "arm64" ? "arm64" : "x64";
  const macName = `MUX-macOS-darwin-${arch}.zip`;
  return {
    version,
    tag,
    url: `https://github.com/${GITHUB_REPO}/releases/tag/${encodeURIComponent(tag)}`,
    notes: "",
    publishedAt: null,
    assets:
      process.platform === "darwin"
        ? [
            {
              name: macName,
              browser_download_url: `https://github.com/${GITHUB_REPO}/releases/download/${encodeURIComponent(tag)}/${macName}`,
              size: 0,
            },
          ]
        : [],
  };
}

function isNewer(candidate: string, current: string): boolean {
  const a = valid(coerce(candidate));
  const b = valid(coerce(current));
  return a !== null && b !== null && gt(a, b);
}

/** Why in-app install isn't possible here, or null when it is. */
async function installBlocker(): Promise<string | null> {
  if (!app.isPackaged) return "Updates install only in the installed app, not in development.";
  if (process.platform === "linux") return "Install the update from the release page on Linux.";
  if (process.platform === "darwin") {
    const bundle = currentAppBundle();
    if (!bundle) return "Couldn't find the app bundle to update.";
    // macOS runs quarantined apps from a random read-only copy ("App Translocation").
    if (bundle.includes("/AppTranslocation/")) {
      return "Move MUX to your Applications folder, then reopen it to enable updates.";
    }
    try {
      await access(path.dirname(bundle), constants.W_OK);
    } catch {
      return `MUX can't write to ${path.dirname(bundle)}. Install the update from the release page.`;
    }
    if (!macAsset()) return "This release has no download for this Mac.";
  }
  return null;
}

function currentAppBundle(): string | null {
  // .../Openanime.app/Contents/MacOS/Openanime -> .../Openanime.app
  const bundle = path.resolve(app.getPath("exe"), "..", "..", "..");
  return bundle.endsWith(".app") ? bundle : null;
}

function macAsset(): ReleaseAsset | null {
  const arch = process.arch === "arm64" ? "arm64" : "x64";
  return (
    latest?.assets.find((a) => a.name.endsWith(".zip") && a.name.includes(`darwin-${arch}`)) ?? null
  );
}

export async function checkForUpdates(): Promise<UpdaterState> {
  if (state.status === "downloading" || state.status === "ready") return state;
  lastCheckStartedAt = Date.now();
  // Keep an update card that's already showing on screen while re-checking.
  if (state.status !== "available") setState({ status: "checking" });
  try {
    latest = await fetchLatestRelease();
  } catch (err) {
    setState({ status: "error", message: err instanceof Error ? err.message : String(err) });
    return state;
  }
  if (!isNewer(latest.version, app.getVersion())) {
    setState({ status: "up-to-date", checkedAt: Date.now() });
    return state;
  }
  const [notes, macSize] = await Promise.all([
    fetchReleaseNotes(latest.tag),
    process.platform === "darwin" && latest.assets[0]
      ? fetchAssetSize(latest.assets[0].browser_download_url)
      : Promise.resolve(0),
  ]);
  latest.notes = notes;
  if (latest.assets[0] && macSize) latest.assets[0].size = macSize;
  const blocker = await installBlocker();
  setState({
    status: "available",
    version: latest.version,
    notes: latest.notes,
    releaseUrl: latest.url,
    canInstall: blocker === null,
    reason: blocker ?? undefined,
    sizeMb:
      process.platform === "darwin" && macAsset()
        ? Math.round((macAsset()?.size ?? 0) / 1_000_000)
        : undefined,
  });
  return state;
}

// ---------------- download ----------------

function releaseFileUrl(release: LatestRelease, name: string): string {
  return `https://github.com/${GITHUB_REPO}/releases/download/${encodeURIComponent(release.tag)}/${encodeURIComponent(name)}`;
}

/** Downloads a release file to `destPath`, reporting progress when `report` is set. */
async function downloadFile(
  url: string,
  destPath: string,
  report?: { version: string; expectedSize?: number }
): Promise<void> {
  const res = await fetch(url, { headers: { "User-Agent": getElectronUserAgent() } });
  if (!res.ok || !res.body) throw new Error(`Download failed (${res.status})`);
  const total = Number(res.headers.get("content-length")) || report?.expectedSize || 0;
  let received = 0;
  let lastSent = 0;
  const body = Readable.fromWeb(res.body as import("node:stream/web").ReadableStream);
  if (report) {
    body.on("data", (chunk: Buffer) => {
      received += chunk.length;
      const now = Date.now();
      // Throttle progress events to ~4/s.
      if (now - lastSent > 250) {
        lastSent = now;
        setState({
          status: "downloading",
          version: report.version,
          percent: total ? Math.min(99, Math.round((received / total) * 100)) : null,
        });
      }
    });
  }
  await pipeline(body, createWriteStream(destPath));
  if (total && (await stat(destPath)).size !== total) throw new Error("Download was incomplete.");
}

/**
 * Checks `filePath` against the release's `<assetName>.sig`. Throws (so nothing is
 * installed) when the signature is missing or doesn't match the MUX key.
 */
async function requireValidSignature(
  release: LatestRelease,
  assetName: string,
  filePath: string
): Promise<void> {
  let signature = "";
  try {
    const res = await fetch(releaseFileUrl(release, `${assetName}.sig`), {
      headers: { "User-Agent": getElectronUserAgent() },
      signal: AbortSignal.timeout(15000),
    });
    if (res.ok) signature = (await res.text()).trim();
  } catch {
    // treated as missing below
  }
  if (!signature) {
    throw new Error(
      "This update isn't signed, so MUX won't install it. Get it from the release page."
    );
  }
  if (!(await verifyUpdateFile(filePath, signature))) {
    throw new Error(
      "This update's signature doesn't match, so MUX won't install it. Get it from the release page."
    );
  }
  log.info("[updater] signature ok", assetName);
}

async function downloadMac(release: LatestRelease): Promise<void> {
  const asset = macAsset();
  if (!asset) throw new Error("No macOS download in this release.");
  const dir = path.join(app.getPath("temp"), "openanime-update", release.version);
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  const zipPath = path.join(dir, asset.name);

  await downloadFile(asset.browser_download_url, zipPath, {
    version: release.version,
    expectedSize: asset.size,
  });
  setState({ status: "downloading", version: release.version, percent: 100, phase: "Verifying" });
  await requireValidSignature(release, asset.name, zipPath);

  setState({ status: "downloading", version: release.version, percent: 100, phase: "Preparing" });
  const extractDir = path.join(dir, "app");
  await mkdir(extractDir, { recursive: true });
  // ditto is the macOS tool for app bundles: keeps symlinks, permissions, and signatures.
  await execFileAsync("/usr/bin/ditto", ["-x", "-k", zipPath, extractDir]);
  // The release may use a different bundle name than the installed app (e.g. after
  // the Openanime -> MUX rename), so take whichever .app the archive contains.
  const bundleName = (await readdir(extractDir)).find((name) => name.endsWith(".app"));
  if (!bundleName) throw new Error("The download doesn't contain an app.");
  const newApp = path.join(extractDir, bundleName);
  await access(path.join(newApp, "Contents", "MacOS"), constants.R_OK);

  // Make sure the archive really is the version we expect before installing it.
  const { stdout } = await execFileAsync("/usr/bin/plutil", [
    "-extract",
    "CFBundleShortVersionString",
    "raw",
    path.join(newApp, "Contents", "Info.plist"),
  ]);
  if (stdout.trim().replace(/^v/i, "") !== release.version) {
    throw new Error(`Downloaded app is version ${stdout.trim()}, expected ${release.version}.`);
  }
  try {
    await execFileAsync("/usr/bin/xattr", ["-dr", "com.apple.quarantine", newApp]);
  } catch {
    // No quarantine attribute to remove: nothing to do.
  }
  stagedAppPath = newApp;
  await rm(zipPath, { force: true });
}

/**
 * Windows: download RELEASES and the full .nupkg, verify both signatures, then let
 * Squirrel install from that local folder (so it only ever sees verified files).
 */
async function downloadWindows(release: LatestRelease): Promise<void> {
  const arm = process.arch === "arm64";
  const dir = path.join(app.getPath("temp"), "openanime-update", `win-${release.version}`);
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });

  const releasesAsset = arm ? "RELEASES-arm64" : "RELEASES";
  const releasesPath = path.join(dir, "RELEASES");
  await downloadFile(releaseFileUrl(release, releasesAsset), releasesPath);
  await requireValidSignature(release, releasesAsset, releasesPath);

  // RELEASES lines: "<SHA1> <file name> <size>". Take the full package.
  const entry = (await readFile(releasesPath, "utf8"))
    .split(/\r?\n/)
    .map((line) =>
      line
        .replace(/^\uFEFF/, "")
        .trim()
        .split(/\s+/)
    )
    .find((parts) => parts.length === 3 && /-full\.nupkg$/i.test(parts[1] ?? ""));
  const packageName = entry?.[1];
  if (!packageName || !/^[\w.-]+$/.test(packageName)) {
    throw new Error("The update's file list is unreadable.");
  }
  // x64 files keep Squirrel's names; ARM files are renamed in the release (see forge.config.ts).
  const packageAsset = arm ? `MUX-Windows-arm64-${release.version}-full.nupkg` : packageName;
  const downloadPath = path.join(dir, `${packageName}.download`);
  await downloadFile(releaseFileUrl(release, packageAsset), downloadPath, {
    version: release.version,
    expectedSize: Number(entry?.[2]) || undefined,
  });
  setState({ status: "downloading", version: release.version, percent: 100, phase: "Verifying" });
  await requireValidSignature(release, packageAsset, downloadPath);
  await rename(downloadPath, path.join(dir, packageName));

  await installFromSquirrelFeed(release, dir);
}

function installFromSquirrelFeed(release: LatestRelease, feedDir: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (!windowsListenersAdded) {
      windowsListenersAdded = true;
      autoUpdater.on("update-downloaded", () => {
        setState({ status: "ready", version: latest?.version ?? release.version });
      });
      autoUpdater.on("error", (err) => {
        setState({ status: "error", message: err.message });
      });
    }
    autoUpdater.once("update-downloaded", () => resolve());
    autoUpdater.once("error", (err) => reject(err));
    autoUpdater.once("update-not-available", () =>
      reject(new Error("The update files aren't in the release yet."))
    );
    // Squirrel reads the verified RELEASES and .nupkg from the local folder.
    autoUpdater.setFeedURL({ url: feedDir });
    autoUpdater.checkForUpdates();
  });
}

export async function downloadUpdate(): Promise<UpdaterState> {
  if (!latest || state.status !== "available") return state;
  const blocker = await installBlocker();
  if (blocker) {
    void shell.openExternal(latest.url);
    return state;
  }
  const release = latest;
  setState({ status: "downloading", version: release.version, percent: 0 });
  try {
    if (process.platform === "darwin") await downloadMac(release);
    else if (process.platform === "win32") await downloadWindows(release);
    setState({ status: "ready", version: release.version });
  } catch (err) {
    setState({
      status: "error",
      message: err instanceof Error ? err.message : String(err),
      releaseUrl: release.url,
    });
  }
  return state;
}

// ---------------- install ----------------

/** Bash script that waits for us to exit, swaps bundles (with rollback), relaunches. */
// TARGET = installed bundle, NEW = staged bundle, DEST = where the new one goes
// (same folder, the new bundle's name). On any failure the old app is restored.
const MAC_SWAP_SCRIPT = `#!/bin/bash
PID="$1"; TARGET="$2"; NEW="$3"; DEST="$4"
for _ in $(seq 1 100); do kill -0 "$PID" 2>/dev/null || break; sleep 0.2; done
BACKUP="$TARGET.previous"
rm -rf "$BACKUP"
if mv "$TARGET" "$BACKUP" && /usr/bin/ditto "$NEW" "$DEST"; then
  rm -rf "$BACKUP"
  OPEN="$DEST"
else
  [ "$DEST" != "$TARGET" ] && rm -rf "$DEST"
  rm -rf "$TARGET"; mv "$BACKUP" "$TARGET"
  OPEN="$TARGET"
fi
/usr/bin/xattr -dr com.apple.quarantine "$OPEN" 2>/dev/null
/usr/bin/open "$OPEN"
`;

export async function installUpdate(): Promise<void> {
  if (state.status !== "ready") return;
  if (process.platform === "win32") {
    autoUpdater.quitAndInstall();
    return;
  }
  if (process.platform === "darwin") {
    const target = currentAppBundle();
    if (!target || !stagedAppPath) return;
    const scriptPath = path.join(app.getPath("temp"), "openanime-update", "install.sh");
    await writeFile(scriptPath, MAC_SWAP_SCRIPT, { mode: 0o755 });
    const dest = path.join(path.dirname(target), path.basename(stagedAppPath));
    const child = spawn(
      "/bin/bash",
      [scriptPath, String(process.pid), target, stagedAppPath, dest],
      {
        detached: true,
        stdio: "ignore",
      }
    );
    child.unref();
    app.quit();
  }
}

/** Window focus: re-check if the last check is stale (only while the updater runs). */
function onWindowFocus(): void {
  if (!timer || state.status === "checking") return;
  if (Date.now() - lastCheckStartedAt < FOCUS_RECHECK_AFTER_MS) return;
  void checkForUpdates();
}

export function startUpdater(): void {
  if (timer) return;
  app.on("browser-window-focus", onWindowFocus);
  firstTimer = setTimeout(() => void checkForUpdates(), FIRST_CHECK_DELAY_MS);
  timer = setInterval(() => void checkForUpdates(), CHECK_INTERVAL_MS);
}

export function stopUpdater(): void {
  app.removeListener("browser-window-focus", onWindowFocus);
  if (firstTimer) clearTimeout(firstTimer);
  if (timer) clearInterval(timer);
  firstTimer = null;
  timer = null;
}
