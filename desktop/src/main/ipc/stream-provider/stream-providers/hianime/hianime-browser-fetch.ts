/**
 * hianime.at sits behind Cloudflare. Plain Node fetch gets the JS challenge page;
 * a warmed Electron session (Chromium TLS + cookies) clears it for API/HTML calls.
 */
import { BrowserWindow, type Session } from "electron";

import { getElectronUserAgent } from "@/main/electron-user-agent";

import { HIANIME_PARTITION, HIANIME_REFERER, isHianimeHost } from "./constants";

const IS_DEV = process.env.NODE_ENV !== "production";
const CHALLENGE_TIMEOUT_MS = 70_000;
/**
 * The warmed window is a full hidden renderer (~100 MB). Close it after this long
 * without requests; the next request re-warms it (cookies persist in the session
 * partition, so the challenge usually passes straight away).
 */
const IDLE_CLOSE_MS = 10 * 60 * 1000;
let idleTimer: ReturnType<typeof setTimeout> | null = null;
let activeFetches = 0;

function clearIdleTimer(): void {
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = null;
}

function scheduleIdleClose(): void {
  clearIdleTimer();
  idleTimer = setTimeout(() => {
    idleTimer = null;
    if (activeFetches > 0 || warmSessionPromise !== null) return;
    const win = browserWindow;
    browserWindow = null;
    discardBrowserWindow(win);
    log("browser:idle-closed");
  }, IDLE_CLOSE_MS);
}

let browserWindow: BrowserWindow | null = null;
let warmSessionPromise: Promise<BrowserWindow> | null = null;
let fetchQueue: Promise<unknown> = Promise.resolve();
let browserClosed = false;

function log(event: string, meta?: Record<string, unknown>): void {
  if (!IS_DEV) return;
  const suffix = meta ? ` ${JSON.stringify(meta)}` : "";
  console.info(`[hianime-browser] ${event}${suffix}`);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function discardBrowserWindow(win: BrowserWindow | null): void {
  if (win && !win.isDestroyed()) {
    win.destroy();
  }
}

function throwIfBrowserClosed(): void {
  if (browserClosed) {
    throw new Error("hianime browser session was closed");
  }
}

/** Destroy the warmed hidden window so closing the app is not blocked. */
export function destroyHianimeBrowser(): void {
  browserClosed = true;
  clearIdleTimer();
  const win = browserWindow;
  browserWindow = null;
  warmSessionPromise = null;
  discardBrowserWindow(win);
}

function looksLikeCfBlock(text: string): boolean {
  const head = text.slice(0, 800).toLowerCase();
  return (
    head.includes("just a moment") ||
    head.includes("attention required") ||
    head.includes("checking your browser") ||
    head.includes("cf-error-details") ||
    head.includes("sorry, you have been blocked")
  );
}

async function waitChallenge(win: BrowserWindow, timeoutMs = CHALLENGE_TIMEOUT_MS): Promise<void> {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    if (win.isDestroyed() || browserClosed) {
      throw new Error("hianime browser session was closed");
    }
    const state = (await win.webContents.executeJavaScript(
      `(() => {
        const t = String(document.title || "").toLowerCase();
        const b = String(document.body?.innerText || "").toLowerCase();
        return {
          blocked:
            t.includes("just a moment") ||
            t.includes("attention required") ||
            b.includes("checking your browser") ||
            b.includes("ddos-guard") ||
            b.includes("captcha") ||
            b.includes("sorry, you have been blocked")
        };
      })()`,
      true
    )) as { blocked: boolean };
    if (!state.blocked) {
      log("challenge:passed", { ms: Date.now() - startedAt });
      return;
    }
    await sleep(1500);
  }
  throw new Error("hianime.at Cloudflare challenge timed out");
}

async function warmHianimeBrowser(): Promise<BrowserWindow> {
  if (browserWindow && !browserWindow.isDestroyed()) {
    return browserWindow;
  }

  throwIfBrowserClosed();
  const startedAt = Date.now();
  const userAgent = getElectronUserAgent();
  log("browser:warm:start");

  const win = new BrowserWindow({
    show: false,
    webPreferences: {
      partition: HIANIME_PARTITION,
      // OS-sandboxed renderer: these windows load third-party sites (and their ads).
      sandbox: true,
      // Never shown: skip decoding the site's images and loading spellcheck.
      images: false,
      spellcheck: false,
    },
  });

  if (browserClosed) {
    discardBrowserWindow(win);
    throwIfBrowserClosed();
  }

  await win.loadURL(HIANIME_REFERER, {
    userAgent,
    httpReferrer: HIANIME_REFERER,
  });
  await waitChallenge(win);
  if (browserClosed) {
    discardBrowserWindow(win);
    throwIfBrowserClosed();
  }
  browserWindow = win;
  log("browser:warm:done", { ms: Date.now() - startedAt });
  return win;
}

async function getHianimeBrowser(): Promise<BrowserWindow> {
  const existing = browserWindow;
  if (existing && !existing.isDestroyed()) {
    return existing;
  }
  throwIfBrowserClosed();

  const inFlight = warmSessionPromise;
  if (inFlight !== null) {
    return inFlight;
  }

  const warming = warmHianimeBrowser().finally(() => {
    warmSessionPromise = null;
  });
  warmSessionPromise = warming;
  return warming;
}

function enqueueFetch<T>(fn: () => Promise<T>): Promise<T> {
  const run = async () => {
    activeFetches += 1;
    clearIdleTimer();
    try {
      return await fn();
    } finally {
      activeFetches -= 1;
      if (activeFetches === 0) scheduleIdleClose();
    }
  };
  const task = fetchQueue.then(run, run);
  fetchQueue = task.then(
    () => undefined,
    () => undefined
  );
  return task;
}

function sanitizeHeaders(headers?: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {
    "User-Agent": getElectronUserAgent(),
    Referer: HIANIME_REFERER,
    "Accept-Language": "en-US,en;q=0.9",
  };
  if (headers) {
    for (const [key, value] of Object.entries(headers)) {
      const lower = key.toLowerCase();
      if (lower === "host" || lower === "connection" || lower === "content-length") continue;
      out[key] = value;
    }
  }
  return out;
}

/** A single request that stalls (seen: 76s) blocks the whole serialized queue. */
const REQUEST_TIMEOUT_MS = 20_000;

async function sessionFetchText(
  session: Session,
  url: string,
  headers: Record<string, string>
): Promise<{ status: number; text: string }> {
  const attempt = async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const response = await session.fetch(url, {
        headers,
        redirect: "follow",
        signal: controller.signal,
      });
      const text = await response.text();
      return { status: response.status, text };
    } finally {
      clearTimeout(timer);
    }
  };
  try {
    return await attempt();
  } catch (err) {
    // Timed out or dropped: one retry, since stalls are usually transient.
    log("fetch:retry", { url: url.slice(0, 120), reason: String(err).slice(0, 80) });
    return attempt();
  }
}

/**
 * Identical requests share one fetch (in flight), and HTML pages are reused for a
 * short while. Playlists/segments (.m3u8 etc.) are never cached: they carry tokens.
 */
const CACHE_TTL_MS = 2 * 60 * 1000;
const MAX_CACHE_ENTRIES = 60;
const inFlight = new Map<string, Promise<string>>();
const responseCache = new Map<string, { text: string; at: number }>();

function isCacheable(url: string): boolean {
  try {
    const u = new URL(url);
    return isHianimeHost(u.hostname) && !/\.(m3u8|ts|mp4|vtt|key)$/i.test(u.pathname);
  } catch {
    return false;
  }
}

/**
 * Fetch text via the warmed Chromium session (hianime.at HTML/API, embeds, HLS).
 * Serializes requests so CF cookie handshake stays consistent.
 */
export async function fetchHianimeText(
  url: string,
  headers?: Record<string, string>
): Promise<string> {
  const key = `${url}|${headers?.Accept ?? ""}|${headers?.["X-Requested-With"] ?? ""}`;
  const cacheable = isCacheable(url);
  if (cacheable) {
    const hit = responseCache.get(key);
    if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.text;
  }
  const pending = inFlight.get(key);
  if (pending !== undefined) return pending;

  const request = fetchHianimeTextUncached(url, headers)
    .then((text) => {
      if (cacheable) {
        responseCache.set(key, { text, at: Date.now() });
        if (responseCache.size > MAX_CACHE_ENTRIES) {
          const oldest: string | undefined = responseCache.keys().next().value as
            | string
            | undefined;
          if (oldest !== undefined) responseCache.delete(oldest);
        }
      }
      return text;
    })
    .finally(() => inFlight.delete(key));
  inFlight.set(key, request);
  return request;
}

async function fetchHianimeTextUncached(
  url: string,
  headers?: Record<string, string>
): Promise<string> {
  return enqueueFetch(async () => {
    const startedAt = Date.now();
    const win = await getHianimeBrowser();
    const session = win.webContents.session;
    const reqHeaders = sanitizeHeaders(headers);

    log("fetch:start", { url: url.slice(0, 120) });

    let result = await sessionFetchText(session, url, reqHeaders);
    if (result.status === 403 || looksLikeCfBlock(result.text)) {
      log("fetch:cf-retry", { status: result.status });
      await win.loadURL(HIANIME_REFERER, {
        userAgent: getElectronUserAgent(),
        httpReferrer: HIANIME_REFERER,
      });
      await waitChallenge(win);
      result = await sessionFetchText(session, url, reqHeaders);
    }

    if (!result.status || result.status >= 400) {
      throw new Error(`hianime.at request failed (${result.status}): ${url}`);
    }
    if (looksLikeCfBlock(result.text)) {
      throw new Error("hianime.at still blocked by Cloudflare");
    }

    log("fetch:done", {
      url: url.slice(0, 120),
      status: result.status,
      ms: Date.now() - startedAt,
    });
    return result.text;
  });
}

export async function ensureHianimeBrowserReady(): Promise<void> {
  await getHianimeBrowser();
}

export function isHianimeSiteUrl(url: string): boolean {
  try {
    return isHianimeHost(new URL(url).hostname);
  } catch {
    return false;
  }
}
