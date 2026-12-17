import { type RefObject, useCallback, useEffect, useRef, useState } from "react";

import {
  FRESH_RECOVERY_STATE,
  type HlsErrorLike,
  type PlaybackDelivery,
  type PlaybackFailure,
  type RecoveryState,
  classifyHlsError,
  classifyMediaElementError,
  describeRecoveryStep,
  planRecovery,
} from "@/renderer/lib/playback-recovery";
import type { PlayerEngineBridge, PlayerMediaLike } from "@/renderer/lib/player-engine-bridge";

export type PlaybackHealthPhase = "ok" | "slow" | "recovering" | "offline";

export interface PlaybackHealth {
  phase: PlaybackHealthPhase;
  /** One line for the status pill, or null when there's nothing to say. */
  message: string | null;
}

interface PlaybackHealthOptions {
  videoRef: RefObject<HTMLVideoElement>;
  bridge: PlayerEngineBridge;
  /** Changes whenever a stream (new, or the same one reloaded) is attached. */
  streamRevision: number;
  /** A stream is attached (the page has a play URL). */
  active: boolean;
  delivery: PlaybackDelivery;
  /** Recovery budgets start over when this changes (source, episode, sub/dub). */
  episodeKey: string;
  /** Load the episode again at `resumeAt`; `freshLink` asks the source for a new stream link. */
  onReload: (request: {
    freshLink: boolean;
    resumeAt: number | null;
    failure: PlaybackFailure;
  }) => void;
  /** Load the episode again through ffmpeg (compatible playback). */
  onCompatible: (request: { resumeAt: number | null; failure: PlaybackFailure }) => void;
  /** Nothing left to try: show the failure. */
  onGiveUp: (failure: PlaybackFailure) => void;
  onLog?: (event: string, meta: Record<string, unknown>) => void;
}

/** Buffering this long shows "the source is slow". */
const SLOW_AFTER_MS = 8_000;
/** Stuck this long (playing, online, not seeking) counts as a stall to recover from. */
const STALL_AFTER_MS = 12_000;
/** Smooth playback this long clears the in-place recovery counts... */
const HEALTHY_RESET_MS = 30_000;
/** ...and this long gives back the reload budget. */
const RELOAD_BUDGET_RESET_MS = 120_000;
/** One failure often arrives twice (hls.js and the <video> element): act once. */
const DUPLICATE_WINDOW_MS = 1_500;
/** Errors this close to the end are the stream running out, not a failure. */
const NEAR_END_SEC = 8;
/** Seeking pauses progress on purpose; don't call it a stall for this long. */
const SEEK_GRACE_MS = 4_000;

const OK: PlaybackHealth = { phase: "ok", message: null };

/**
 * Watches the player and fixes what it can by itself: waits out a lost
 * connection, reconnects, recovers damaged media, refreshes expired links and
 * falls back to compatible playback. Only when all of that fails does it hand
 * the failure to the page (onGiveUp), which offers another source.
 */
export function usePlaybackHealth(options: PlaybackHealthOptions): {
  health: PlaybackHealth;
  /** Start over (a manual retry or a new source): full budgets, no pending waits. */
  reset: () => void;
} {
  const { videoRef, bridge, streamRevision, active, episodeKey } = options;
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const [health, setHealth] = useState<PlaybackHealth>(OK);
  const show = useCallback((phase: PlaybackHealthPhase, message: string | null) => {
    setHealth((current) =>
      current.phase === phase && current.message === message ? current : { phase, message }
    );
  }, []);

  const recoveryRef = useRef<RecoveryState>(FRESH_RECOVERY_STATE);
  const lastStepAtRef = useRef(0);
  /** Set while waiting for the connection to come back. */
  const waitingForOnlineRef = useRef<{ resumeAt: number | null; wasPlaying: boolean } | null>(null);

  const reset = useCallback(() => {
    recoveryRef.current = FRESH_RECOVERY_STATE;
    lastStepAtRef.current = 0;
    waitingForOnlineRef.current = null;
    show("ok", null);
  }, [show]);

  // A different episode (or source, or sub/dub) gets full budgets.
  useEffect(() => {
    reset();
  }, [episodeKey, reset]);

  useEffect(() => {
    if (!active) {
      if (!waitingForOnlineRef.current) show("ok", null);
      return;
    }
    const video = videoRef.current;
    if (!video) return;
    let disposed = false;

    let lastProgress = { time: video.currentTime, at: Date.now() };
    let waitingSince: number | null = null;
    let healthySince: number | null = null;
    let seekGraceUntil = 0;

    const log = (event: string, meta: Record<string, unknown>) =>
      optionsRef.current.onLog?.(event, meta);
    const position = () =>
      Number.isFinite(video.currentTime) && video.currentTime > 0 ? video.currentTime : null;
    const nearEnd = () =>
      Number.isFinite(video.duration) &&
      video.duration > 0 &&
      video.currentTime >= video.duration - NEAR_END_SEC;

    const handle = (failure: PlaybackFailure) => {
      if (disposed) return;
      const now = Date.now();
      if (now - lastStepAtRef.current < DUPLICATE_WINDOW_MS) return;
      const runningOut =
        nearEnd() &&
        (failure.kind === "network" || failure.kind === "expired" || failure.kind === "stalled");
      if (runningOut) {
        log("ignored-near-end", { ...failure });
        return;
      }
      lastStepAtRef.current = now;

      const engine = bridge.engine();
      const { delivery } = optionsRef.current;
      const state = recoveryRef.current;
      const step = planRecovery(failure, state, { delivery, hasEngine: engine != null });
      log("recovery", { ...failure, step: step.action, delivery, at: position() });
      const message = describeRecoveryStep(step, failure);

      switch (step.action) {
        case "wait-online":
          waitingForOnlineRef.current = { resumeAt: position(), wasPlaying: !video.paused };
          show("offline", message);
          return;
        case "restart-loading":
          recoveryRef.current = { ...state, restarts: state.restarts + 1 };
          show("recovering", message);
          try {
            engine?.startLoad(video.currentTime);
          } catch {
            // If that didn't take, the watchdog or the next error moves on a step.
          }
          return;
        case "recover-media":
          recoveryRef.current = { ...state, mediaRecoveries: state.mediaRecoveries + 1 };
          show("recovering", message);
          try {
            if (step.swapAudioCodec) engine?.swapAudioCodec();
            engine?.recoverMediaError();
          } catch {
            // Same as above.
          }
          return;
        case "reload":
          recoveryRef.current = { ...state, reloads: state.reloads + 1 };
          show("recovering", message);
          optionsRef.current.onReload({ freshLink: step.freshLink, resumeAt: position(), failure });
          return;
        case "compatible":
          show("recovering", message);
          optionsRef.current.onCompatible({ resumeAt: position(), failure });
          return;
        case "give-up":
          show("ok", null);
          optionsRef.current.onGiveUp(failure);
          return;
      }
    };

    // Errors. hls.js reports fatal ones on the player's media object as an
    // ErrorEvent carrying its own data; that object also repeats the <video>'s
    // native errors as plain events. Listen there, or on the <video> until the
    // media object exists.
    const onError = (event: Event) => {
      const data = (event as ErrorEvent).error as { data?: HlsErrorLike } | undefined;
      const online = navigator.onLine;
      const failure = data?.data
        ? classifyHlsError(data.data, online)
        : classifyMediaElementError(video.error?.code, online);
      if (failure) handle(failure);
    };
    let errorSource: EventTarget | null = null;
    const listenForErrors = (media: PlayerMediaLike | null) => {
      errorSource?.removeEventListener("error", onError);
      errorSource = media ?? video;
      errorSource.addEventListener("error", onError);
    };
    listenForErrors(bridge.media);
    const unsubscribe = bridge.subscribe(listenForErrors);

    const onWaiting = () => {
      waitingSince ??= Date.now();
    };
    const onProgress = () => {
      if (video.currentTime === lastProgress.time) return;
      lastProgress = { time: video.currentTime, at: Date.now() };
      if (waitingSince != null) {
        waitingSince = null;
        if (!waitingForOnlineRef.current) show("ok", null);
      }
    };
    const onPlaying = () => {
      waitingSince = null;
      if (!waitingForOnlineRef.current) show("ok", null);
    };
    const onSeeking = () => {
      seekGraceUntil = Date.now() + SEEK_GRACE_MS;
    };
    video.addEventListener("waiting", onWaiting);
    video.addEventListener("timeupdate", onProgress);
    video.addEventListener("playing", onPlaying);
    video.addEventListener("seeking", onSeeking);

    // Connection. Losing it isn't an error yet: what's buffered keeps playing.
    let offlineNoticeShown = false;
    const onOffline = () => {
      if (video.paused && waitingSince == null) return;
      offlineNoticeShown = true;
      show("offline", "You're offline. Playing what's already loaded.");
    };
    const onOnline = () => {
      const waited = waitingForOnlineRef.current;
      if (!waited) {
        if (offlineNoticeShown) show("ok", null);
        offlineNoticeShown = false;
        return;
      }
      offlineNoticeShown = false;
      waitingForOnlineRef.current = null;
      log("back-online", { at: position() });
      show("recovering", "Back online. Reconnecting…");
      const engine = bridge.engine();
      if (engine) {
        try {
          engine.startLoad(video.currentTime);
          if (waited.wasPlaying) void video.play().catch(() => undefined);
          return;
        } catch {
          // Fall through to a reload.
        }
      }
      optionsRef.current.onReload({
        freshLink: false,
        resumeAt: waited.resumeAt,
        failure: { kind: "offline", code: "back-online" },
      });
    };
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);

    // Watchdog: once a second, look for buffering that doesn't end by itself.
    const timer = window.setInterval(() => {
      const now = Date.now();
      if (video.paused || video.ended || waitingForOnlineRef.current) {
        healthySince = null;
        return;
      }
      const stuckFor = now - lastProgress.at;
      const buffering =
        waitingSince != null || video.readyState < HTMLMediaElement.HAVE_FUTURE_DATA;
      if (!buffering || stuckFor < 1_000) {
        healthySince ??= now;
        const healthyFor = now - healthySince;
        const state = recoveryRef.current;
        if (healthyFor >= HEALTHY_RESET_MS && (state.restarts > 0 || state.mediaRecoveries > 0)) {
          recoveryRef.current = { ...state, restarts: 0, mediaRecoveries: 0 };
        }
        if (healthyFor >= RELOAD_BUDGET_RESET_MS && recoveryRef.current.reloads > 0) {
          recoveryRef.current = { ...recoveryRef.current, reloads: 0 };
        }
        return;
      }
      healthySince = null;
      if (!navigator.onLine || now < seekGraceUntil) return;
      if (stuckFor >= STALL_AFTER_MS && now - lastStepAtRef.current >= STALL_AFTER_MS) {
        handle({ kind: "stalled", code: "watchdog" });
        return;
      }
      if (stuckFor >= SLOW_AFTER_MS && now - lastStepAtRef.current >= SLOW_AFTER_MS) {
        show("slow", "The source is slow. Still loading…");
      }
    }, 1_000);

    return () => {
      disposed = true;
      window.clearInterval(timer);
      unsubscribe();
      errorSource?.removeEventListener("error", onError);
      video.removeEventListener("waiting", onWaiting);
      video.removeEventListener("timeupdate", onProgress);
      video.removeEventListener("playing", onPlaying);
      video.removeEventListener("seeking", onSeeking);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
    };
  }, [active, streamRevision, bridge, videoRef, show]);

  return { health, reset };
}
