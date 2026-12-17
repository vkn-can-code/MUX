/**
 * What went wrong with playback, and what to try next. Pure functions: the
 * watch page's health hook feeds them events and carries out the steps.
 *
 * The order of attempts follows how these failures usually go away:
 * - offline: nothing works until the connection is back, so wait for it;
 * - an expired link (401/403/404/410): ask the source for a fresh one;
 * - a slow or flaky server: let hls.js load again, then get a fresh link;
 * - damaged or unusual media: hls.js's own recovery, then the same stream
 *   through ffmpeg ("compatible playback"), which rewrites what Chromium can't read.
 */

/** How the episode reaches the player. */
export type PlaybackDelivery =
  /** HLS played by hls.js through MUX's header proxy (fast start, instant seeking). */
  | "direct"
  /** HLS rewritten by ffmpeg first: slower to start, but plays streams Chromium rejects. */
  | "compatible"
  /** A plain video file (MP4) through the header proxy. */
  | "file";

export type PlaybackFailureKind =
  | "offline"
  | "network"
  | "expired"
  | "decode"
  | "unsupported"
  | "stalled"
  | "unknown";

export interface PlaybackFailure {
  kind: PlaybackFailureKind;
  /** hls.js error details or the media error name, for logs and "Copy details". */
  code: string;
  httpStatus?: number;
}

/** The parts of hls.js's ErrorData used here (loose: it arrives through a DOM event). */
export interface HlsErrorLike {
  type?: string;
  details?: string;
  fatal?: boolean;
  response?: { code?: number };
}

/** The stream itself can't be read as sent: compatible playback can rewrite it. */
const UNSUPPORTED_DETAILS = new Set([
  "manifestIncompatibleCodecsError",
  "manifestParsingError",
  "levelParsingError",
  "bufferAddCodecError",
  "bufferIncompatibleCodecsError",
  "fragParsingError",
]);
const STALL_DETAILS = new Set(["bufferStalledError", "bufferNudgeOnStall", "bufferSeekOverHole"]);
/** Statuses a source returns once a signed stream link has expired or been revoked. */
const EXPIRED_STATUSES = new Set([401, 403, 404, 410]);

export function classifyHlsError(data: HlsErrorLike, online: boolean): PlaybackFailure {
  const code = data.details ?? data.type ?? "hlsError";
  const status = data.response?.code;
  const httpStatus = typeof status === "number" && status > 0 ? status : undefined;
  if (data.type === "networkError") {
    if (!online) return { kind: "offline", code, httpStatus };
    if (httpStatus != null && EXPIRED_STATUSES.has(httpStatus)) {
      return { kind: "expired", code, httpStatus };
    }
    return { kind: "network", code, httpStatus };
  }
  if (data.type === "mediaError") {
    if (data.details && UNSUPPORTED_DETAILS.has(data.details)) return { kind: "unsupported", code };
    if (data.details && STALL_DETAILS.has(data.details)) return { kind: "stalled", code };
    return { kind: "decode", code };
  }
  if (data.type === "muxError" || data.type === "keySystemError") {
    return { kind: "unsupported", code };
  }
  return { kind: "unknown", code };
}

/**
 * An error from the <video> element itself (MediaError.code). Code 1 means the
 * load was aborted (a new source, or leaving the page): not a failure.
 */
export function classifyMediaElementError(
  code: number | undefined,
  online: boolean
): PlaybackFailure | null {
  switch (code) {
    case 1:
      return null;
    case 2:
      return { kind: online ? "network" : "offline", code: "MEDIA_ERR_NETWORK" };
    case 3:
      return { kind: "decode", code: "MEDIA_ERR_DECODE" };
    case 4:
      return { kind: "unsupported", code: "MEDIA_ERR_SRC_NOT_SUPPORTED" };
    default:
      return { kind: "unknown", code: `MEDIA_ERR_${String(code ?? "UNKNOWN")}` };
  }
}

export type RecoveryStep =
  | { action: "wait-online" }
  /** hls.js loads again from the current position, in place. */
  | { action: "restart-loading" }
  /** hls.js rebuilds its media buffers in place (optionally swapping the audio codec). */
  | { action: "recover-media"; swapAudioCodec: boolean }
  /** A new player for the same episode at the same position; freshLink asks the source again. */
  | { action: "reload"; freshLink: boolean }
  /** The same episode through ffmpeg. */
  | { action: "compatible" }
  | { action: "give-up" };

export interface RecoveryState {
  /** In-place reloads (hls.js startLoad) since playback last ran smoothly. */
  restarts: number;
  /** hls.js media recoveries since playback last ran smoothly. */
  mediaRecoveries: number;
  /** Full reloads for this episode. */
  reloads: number;
}

export const FRESH_RECOVERY_STATE: RecoveryState = { restarts: 0, mediaRecoveries: 0, reloads: 0 };

const MAX_RESTARTS = 2;
const MAX_MEDIA_RECOVERIES = 2;
const MAX_RELOADS = 2;

export function planRecovery(
  failure: PlaybackFailure,
  state: RecoveryState,
  context: { delivery: PlaybackDelivery; hasEngine: boolean }
): RecoveryStep {
  const reloadOrGiveUp = (freshLink: boolean, budget = MAX_RELOADS): RecoveryStep =>
    state.reloads < budget ? { action: "reload", freshLink } : { action: "give-up" };

  switch (failure.kind) {
    case "offline":
      return { action: "wait-online" };
    case "expired":
      return reloadOrGiveUp(true);
    case "network":
    case "stalled":
      if (context.hasEngine && state.restarts < MAX_RESTARTS) return { action: "restart-loading" };
      return reloadOrGiveUp(true);
    case "decode":
      if (context.hasEngine && state.mediaRecoveries < MAX_MEDIA_RECOVERIES) {
        // The second try also swaps the audio codec: hls.js's fix for streams
        // that label their AAC wrongly.
        return { action: "recover-media", swapAudioCodec: state.mediaRecoveries === 1 };
      }
      if (context.delivery === "direct") return { action: "compatible" };
      return reloadOrGiveUp(false, 1);
    case "unsupported":
      return context.delivery === "direct" ? { action: "compatible" } : { action: "give-up" };
    case "unknown":
      return reloadOrGiveUp(true, 1);
  }
}

/** One line for the status pill while a step runs. */
export function describeRecoveryStep(step: RecoveryStep, failure: PlaybackFailure): string | null {
  switch (step.action) {
    case "wait-online":
      return "You're offline. Playback continues when you're back online.";
    case "restart-loading":
      return "Reconnecting to the stream…";
    case "recover-media":
      return "Recovering the video…";
    case "reload":
      return failure.kind === "expired"
        ? "The stream link expired. Getting a new one…"
        : "Reloading the stream…";
    case "compatible":
      return "Switching to compatible playback…";
    case "give-up":
      return null;
  }
}

export interface FailureDescription {
  title: string;
  detail: string;
}

/** A failure as the player shows it, plus text the user can paste into a bug report. */
export interface FailureReport extends FailureDescription {
  diagnostics: string;
}

/** What to tell the user once MUX has run out of things to try. */
export function describePlaybackFailure(
  failure: PlaybackFailure,
  sourceLabel: string | null
): FailureDescription {
  const source = sourceLabel ?? "The source";
  switch (failure.kind) {
    case "offline":
      return {
        title: "You're offline",
        detail: "Check your internet connection. MUX picks up where you left off once it's back.",
      };
    case "expired":
      return {
        title: "The stream link stopped working",
        detail: `${source} rejected the link, and a fresh one failed too.`,
      };
    case "network":
      return {
        title: "The stream server isn't responding",
        detail: `MUX retried several times. ${source} may be overloaded right now.`,
      };
    case "stalled":
      return {
        title: "The stream stopped sending video",
        detail: "It stalled and didn't come back after reloading.",
      };
    case "decode":
      return {
        title: "This part of the video is damaged",
        detail: "The video data couldn't be decoded, even after reloading it.",
      };
    case "unsupported":
      return {
        title: "This stream can't be played",
        detail: "Its format isn't supported, and compatible playback didn't help.",
      };
    case "unknown":
      return {
        title: "Playback stopped",
        detail: "Something went wrong that reloading didn't fix.",
      };
  }
}

/**
 * Plain words for an error from looking up the episode's stream (the provider
 * step, before any video loads). The raw message goes in "Copy details".
 */
export function describeStreamLookupError(
  raw: string,
  sourceLabel: string | null,
  online: boolean
): FailureDescription {
  const source = sourceLabel ?? "The source";
  if (!online) {
    return {
      title: "You're offline",
      detail: "Check your internet connection, then try again.",
    };
  }
  if (/ffmpeg/i.test(raw)) {
    return {
      title: "Compatible playback isn't available",
      detail: "MUX's video converter is missing. Reinstalling MUX puts it back.",
    };
  }
  if (/\b404\b|not found|no (stream|episode|sources?)|not available|unavailable/i.test(raw)) {
    return {
      title: `${source} doesn't have this episode`,
      detail: "Try another source, or switch between Sub and Dub.",
    };
  }
  if (/\b(400|401|403|429)\b|forbidden|bad request|too many requests|blocked/i.test(raw)) {
    return {
      title: `${source} refused the request`,
      detail:
        "It may be limiting requests right now. Try another source, or try again in a minute.",
    };
  }
  if (
    /time(d)? ?out|ETIMEDOUT|ECONNRESET|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|fetch failed|network/i.test(
      raw
    )
  ) {
    return {
      title: `Couldn't reach ${source}`,
      detail: "The site didn't answer. Try again, or use another source.",
    };
  }
  if (/\b5\d\d\b|server error|bad gateway|service unavailable/i.test(raw)) {
    return {
      title: `${source} is having problems`,
      detail: "Its server returned an error. Try another source, or try again later.",
    };
  }
  return {
    title: "Couldn't load this episode",
    detail: raw,
  };
}
