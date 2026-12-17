import {
  ArrowLeft,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Download,
  FastForward,
  Loader2,
  Maximize2,
  PictureInPicture2,
  RefreshCw,
  Settings2,
  SkipForward,
  WifiOff,
} from "lucide-react";
import React, { useCallback, useEffect, useRef, useState } from "react";

import type { PlaybackHealth } from "@/renderer/hooks/use-playback-health";
import { usePlayerHotkeys } from "@/renderer/hooks/use-player-hotkeys";
import { isMiniPlayerActive, setMiniPlayer, useMiniPlayer } from "@/renderer/lib/mini-player";
import type { FailureReport } from "@/renderer/lib/playback-recovery";
import type { PlayerEngineBridge } from "@/renderer/lib/player-engine-bridge";
import { usePlayerPreferences } from "@/renderer/lib/player-preferences";
import {
  SUBTITLE_OFFSET_LIMIT_SEC,
  readShowPlaybackPrefs,
  updateShowPlaybackPrefs,
} from "@/renderer/lib/show-playback-prefs";
import {
  SUBTITLE_BACKGROUNDS,
  SUBTITLE_COLORS,
  SUBTITLE_SIZES,
  useSubtitlePreferences,
} from "@/renderer/lib/subtitle-preferences";
import { type UpscalerInfo, isUpscalerSupported } from "@/renderer/lib/upscaler";
import { cn } from "@/renderer/lib/utils";
import type { PartyEpisode } from "@/renderer/lib/watch-party";
import type { SkipTimeSegment } from "@/shared/skip-times-types";

import { Button } from "../ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select";
import { useHotkeyBadge } from "./hotkey-badge";
import { UpscalerOptions } from "./upscaler-button";
import { UpscalerLayer } from "./upscaler-layer";
import { type PlayerSubtitleTrack, VideoJsReactPlayer } from "./videojs-react-player";
import {
  WatchPartyButton,
  WatchPartyElsewhere,
  WatchPartyReactions,
  useWatchPartySync,
} from "./watch-party";

const watchSelectTriggerClass =
  "h-8 w-[160px] border-white/25 bg-white/[0.12] text-white shadow-sm backdrop-blur-xl ring-offset-0 ring-offset-transparent placeholder:text-white/55 focus:ring-2 focus:ring-white/30 focus:ring-offset-0 hover:bg-white/[0.18] [&>svg]:text-white/75";

const watchSelectContentClass =
  "z-[120] max-h-[min(24rem,70vh)] rounded-xl border border-white/20 bg-black/50 p-1 text-white shadow-2xl shadow-black/50 backdrop-blur-2xl";

const watchSelectItemClass =
  "rounded-lg py-2 pl-8 pr-2 text-white/95 cursor-pointer focus:bg-white/[0.14] focus:text-white data-[highlighted]:bg-white/[0.14] data-[highlighted]:text-white data-[state=checked]:bg-white/[0.08]";

const SUBTITLES_OFF_VALUE = "__off__";

/** The frame-reuse suggestion shows at most once per app session. */
let frameReuseSuggested = false;

const AUTO_NEXT_COUNTDOWN_SEC = 5;
/** How long the "Intro skipped" notice stays up. */
const AUTO_SKIP_NOTICE_MS = 4000;

/** Overlays rise in from the bottom right; reduced-motion users get no movement. */
const overlayEnterClass =
  "animate-in fade-in-0 slide-in-from-bottom-2 zoom-in-95 duration-200 ease-out motion-reduce:animate-none";

const overlayButtonClass =
  "h-9 border border-white/25 bg-black/60 px-4 text-white shadow-lg backdrop-blur-xl hover:bg-black/75 hover:text-white gap-2";

const SKIP_LABELS: Record<SkipTimeSegment["kind"], string> = {
  intro: "Skip intro",
  outro: "Skip outro",
  recap: "Skip recap",
};

const SKIPPED_LABELS: Record<SkipTimeSegment["kind"], string> = {
  intro: "Intro skipped",
  outro: "Outro skipped",
  recap: "Recap skipped",
};

function isAutoSkipKind(
  kind: SkipTimeSegment["kind"],
  prefs: { autoSkipIntro: boolean; autoSkipOutro: boolean }
): boolean {
  // Recaps sit at the start of an episode, so they follow the intro setting.
  return kind === "outro" ? prefs.autoSkipOutro : prefs.autoSkipIntro;
}

export interface PlayerSourceOption {
  id: string;
  label: string;
}

interface WatchVideoPlayerShellProps {
  playUrl: string;
  streamRevision: number;
  loadingEpisode: boolean;
  transcodeProgress: {
    active: boolean;
    progressPercent: number | null;
    message: string;
  } | null;
  streamError: string | null;
  playbackError: string | null;
  displayName: string;
  isDub: boolean;
  showLoading: boolean;
  hasShowDetails: boolean;
  showError: string | null;
  currentEpisode: number;
  videoRef: React.RefObject<HTMLVideoElement>;
  /** Show id: speed, volume and subtitle offset are remembered per show. */
  showKey?: string | null;
  subtitleTracks?: PlayerSubtitleTrack[];
  streamQualities?: Array<{ id: string; label: string }>;
  selectedQuality?: string | null;
  onBack: () => void;
  onDownload?: () => void;
  isDownloading?: boolean;
  isDownloaded?: boolean;
  onQualitySelect?: (qualityId: string) => void;
  /** Intro/outro/recap segments for the current episode. */
  skipSegments?: SkipTimeSegment[];
  /** Next episode number in the current mode, or null on the last episode. */
  nextEpisode?: number | null;
  onPlayNextEpisode?: () => void;
  /** Stream sources the user can switch between. */
  sources?: PlayerSourceOption[];
  activeSourceId?: string | null;
  sourceSwitching?: boolean;
  onSourceSelect?: (sourceId: string) => void;
  /** Label of the next source to offer when playback fails, e.g. "AllAnime". */
  nextSourceLabel?: string | null;
  onTryNextSource?: () => void;
  onRetryStream: () => void;
  /** This episode for watch party sync (null: party controls hidden). */
  partyEpisode?: PartyEpisode | null;
  /** Live playback state: reconnecting, offline, or a slow source. */
  health?: PlaybackHealth;
  /** Plain-language version of `playbackError`, once MUX ran out of things to try. */
  playbackFailure?: FailureReport | null;
  /** Plain-language version of `streamError`. */
  streamErrorInfo?: FailureReport | null;
  /** Says why the stream is loading again (shown on the loading screen). */
  recoveryNote?: string | null;
  /** Switches to the next lower quality, when there is one. */
  onLowerQuality?: (() => void) | null;
  /** Hands the player's media object and hls.js engine to the page's recovery logic. */
  engineBridge?: PlayerEngineBridge;
  onLoadedMetadata: React.ReactEventHandler<HTMLVideoElement>;
  onPause: React.ReactEventHandler<HTMLVideoElement>;
  onEnded: React.ReactEventHandler<HTMLVideoElement>;
  onPlaying: React.ReactEventHandler<HTMLVideoElement>;
  onError?: React.ReactEventHandler<HTMLVideoElement>;
}

export function WatchVideoPlayerShell({
  partyEpisode,
  playUrl,
  streamRevision,
  loadingEpisode,
  transcodeProgress,
  streamError,
  playbackError,
  displayName,
  isDub,
  showLoading,
  hasShowDetails,
  showError,
  currentEpisode,
  videoRef,
  showKey,
  subtitleTracks,
  streamQualities,
  selectedQuality,
  onBack,
  onDownload,
  isDownloading,
  isDownloaded,
  onQualitySelect,
  skipSegments,
  nextEpisode,
  onPlayNextEpisode,
  sources,
  activeSourceId,
  sourceSwitching,
  onSourceSelect,
  nextSourceLabel,
  onTryNextSource,
  onRetryStream,
  health,
  playbackFailure,
  streamErrorInfo,
  recoveryNote,
  onLowerQuality,
  engineBridge,
  onLoadedMetadata,
  onPause,
  onEnded,
  onPlaying,
  onError,
}: WatchVideoPlayerShellProps) {
  const shellRef = useRef<HTMLDivElement | null>(null);
  const hideControlsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [arePlayerControlsVisible, setArePlayerControlsVisible] = useState(true);
  const [isTopChromeHovered, setIsTopChromeHovered] = useState(false);
  const [activeSubtitleLabel, setActiveSubtitleLabel] = useState<string | null>(null);
  /** The user picked subtitles (or turned them off) for this stream: no auto default. */
  const subtitleChosenRef = useRef(false);
  /** Last track shown, for turning subtitles back on with the captions button. */
  const lastSubtitleLabelRef = useRef<string | null>(null);
  useEffect(() => {
    if (activeSubtitleLabel) lastSubtitleLabelRef.current = activeSubtitleLabel;
  }, [activeSubtitleLabel]);
  const onSubtitleToggle = useCallback(
    (on: boolean) => {
      subtitleChosenRef.current = true;
      if (!on) {
        setActiveSubtitleLabel(null);
        return;
      }
      const labels = subtitleTracks?.map((t) => t.label) ?? [];
      const last = lastSubtitleLabelRef.current;
      setActiveSubtitleLabel(
        last && labels.includes(last)
          ? last
          : (subtitleTracks?.find((t) => t.default)?.label ?? labels[0] ?? null)
      );
    },
    [subtitleTracks]
  );
  const [activeSkipSegment, setActiveSkipSegment] = useState<SkipTimeSegment | null>(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("playback");
  // A tab can disappear (no subtitles, no WebGPU): fall back to Playback.
  const settingsTabShown: SettingsTab =
    (settingsTab === "subtitles" && !subtitleTracks?.length) ||
    (settingsTab === "upscaler" && !isUpscalerSupported())
      ? "playback"
      : settingsTab;
  const [isPartyOpen, setIsPartyOpen] = useState(false);
  /** Set when the GPU couldn't run the upscaler this session. */
  const [upscalerError, setUpscalerError] = useState(false);
  const [upscaleInfo, setUpscaleInfo] = useState<UpscalerInfo | null>(null);
  // Space, F, M, arrows… work without clicking the player first.
  const hotkeyBadge = useHotkeyBadge();
  usePlayerHotkeys(videoRef, Boolean(playUrl), hotkeyBadge.show);
  const [subtitlePrefs, updateSubtitlePrefs] = useSubtitlePreferences();
  const [subtitleOffset, setSubtitleOffset] = useState(
    () => readShowPlaybackPrefs(showKey).subtitleOffsetSec ?? 0
  );
  useEffect(() => {
    setSubtitleOffset(readShowPlaybackPrefs(showKey).subtitleOffsetSec ?? 0);
  }, [showKey]);
  const changeSubtitleOffset = (next: number) => {
    const clamped = Math.max(
      -SUBTITLE_OFFSET_LIMIT_SEC,
      Math.min(SUBTITLE_OFFSET_LIMIT_SEC, Math.round(next * 10) / 10)
    );
    setSubtitleOffset(clamped);
    updateShowPlaybackPrefs(showKey, { subtitleOffsetSec: clamped });
  };

  /** Current speed, mirrored from the video for the slider in Settings. */
  const [speed, setSpeed] = useState(1);
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !playUrl) return;
    const sync = () => setSpeed(video.playbackRate);
    sync();
    video.addEventListener("ratechange", sync);
    return () => video.removeEventListener("ratechange", sync);
  }, [videoRef, playUrl, streamRevision]);

  // Speed and volume are remembered per show: restored when a stream loads,
  // saved whenever they change.
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !playUrl || !showKey) return;
    const restore = () => {
      const saved = readShowPlaybackPrefs(showKey);
      if (saved.speed != null) video.playbackRate = saved.speed;
      if (saved.volume != null) video.volume = saved.volume;
    };
    restore();
    const onRate = () => updateShowPlaybackPrefs(showKey, { speed: video.playbackRate });
    const onVolume = () => updateShowPlaybackPrefs(showKey, { volume: video.volume });
    video.addEventListener("loadedmetadata", restore);
    video.addEventListener("ratechange", onRate);
    video.addEventListener("volumechange", onVolume);
    return () => {
      video.removeEventListener("loadedmetadata", restore);
      video.removeEventListener("ratechange", onRate);
      video.removeEventListener("volumechange", onVolume);
    };
  }, [videoRef, playUrl, streamRevision, showKey]);
  const [prefs, updatePrefs] = usePlayerPreferences();
  const autoNextEnabled = prefs.autoplayNext;
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  /** The upscaler reported heavy GPU use: offer to skip repeated frames. */
  const [suggestFrameReuse, setSuggestFrameReuse] = useState(false);
  const onUpscalerBusy = useCallback(() => {
    const current = prefsRef.current;
    if (current.frameReuse || current.frameReuseNoAsk || frameReuseSuggested) return;
    frameReuseSuggested = true;
    setSuggestFrameReuse(true);
  }, []);
  /** Shown briefly after an automatic skip, with a way to jump back. */
  const [autoSkipNotice, setAutoSkipNotice] = useState<{
    kind: SkipTimeSegment["kind"];
    fromSec: number;
  } | null>(null);
  /** Seconds left before auto-playing the next episode, or null when no countdown runs. */
  const [autoNextSecondsLeft, setAutoNextSecondsLeft] = useState<number | null>(null);
  const onPlayNextEpisodeRef = useRef(onPlayNextEpisode);
  onPlayNextEpisodeRef.current = onPlayNextEpisode;

  // Show the skip button while playback is inside a known segment. Listen on the
  // element directly: wrapping player handlers would remount HlsVideo.
  useEffect(() => {
    setActiveSkipSegment(null);
    setAutoSkipNotice(null);
    const video = videoRef.current;
    if (!playUrl || !video || !skipSegments?.length) return;

    // Each segment auto-skips once, so seeking back into it (or "Watch it") is respected.
    const autoSkipped = new Set<number>();

    const onTimeUpdate = () => {
      const t = video.currentTime;
      const autoTarget = skipSegments.find(
        (s) =>
          !autoSkipped.has(s.startSec) &&
          t >= s.startSec &&
          t < s.endSec - 1 &&
          s.autoSkip &&
          isAutoSkipKind(s.kind, prefsRef.current)
      );
      if (autoTarget) {
        autoSkipped.add(autoTarget.startSec);
        const runsToEnd = Number.isFinite(video.duration) && video.duration - autoTarget.endSec < 3;
        if (autoTarget.kind === "outro" && runsToEnd && onPlayNextEpisodeRef.current) {
          // Let the autoplay countdown (or the end screen) take over.
          video.currentTime = Math.max(0, video.duration - 0.25);
          return;
        }
        video.currentTime = autoTarget.endSec;
        setAutoSkipNotice({ kind: autoTarget.kind, fromSec: autoTarget.startSec });
        return;
      }
      // Hide the button for the last second so it doesn't flash as the segment ends.
      const segment = skipSegments.find((s) => t >= s.startSec && t < s.endSec - 1) ?? null;
      setActiveSkipSegment((current) =>
        current?.startSec === segment?.startSec && current?.kind === segment?.kind
          ? current
          : segment
      );
    };

    video.addEventListener("timeupdate", onTimeUpdate);
    return () => {
      video.removeEventListener("timeupdate", onTimeUpdate);
    };
  }, [playUrl, streamRevision, skipSegments, videoRef]);

  // Start the auto-next countdown when the episode ends.
  useEffect(() => {
    setAutoNextSecondsLeft(null);
    const video = videoRef.current;
    if (!playUrl || !video || nextEpisode == null || !autoNextEnabled) return;

    const onEnded = () => {
      setAutoNextSecondsLeft(AUTO_NEXT_COUNTDOWN_SEC);
    };
    // Seeking back after the end cancels a pending countdown.
    const onPlay = () => {
      setAutoNextSecondsLeft(null);
    };

    video.addEventListener("ended", onEnded);
    video.addEventListener("play", onPlay);
    return () => {
      video.removeEventListener("ended", onEnded);
      video.removeEventListener("play", onPlay);
    };
  }, [playUrl, streamRevision, nextEpisode, autoNextEnabled, videoRef]);

  useEffect(() => {
    if (autoNextSecondsLeft == null) return;
    if (autoNextSecondsLeft <= 0) {
      setAutoNextSecondsLeft(null);
      onPlayNextEpisodeRef.current?.();
      return;
    }
    const timer = setTimeout(() => {
      setAutoNextSecondsLeft((s) => (s == null ? null : s - 1));
    }, 1000);
    return () => {
      clearTimeout(timer);
    };
  }, [autoNextSecondsLeft]);

  const skipActiveSegment = () => {
    const video = videoRef.current;
    if (!video || !activeSkipSegment) return;
    const target = activeSkipSegment.endSec;
    // An outro that runs to the end is "skip to next episode" when one exists.
    if (
      activeSkipSegment.kind === "outro" &&
      Number.isFinite(video.duration) &&
      video.duration - target < 3 &&
      nextEpisode != null &&
      onPlayNextEpisode
    ) {
      onPlayNextEpisode();
      return;
    }
    video.currentTime = Number.isFinite(video.duration)
      ? Math.min(target, Math.max(0, video.duration - 0.25))
      : target;
    setActiveSkipSegment(null);
  };

  useEffect(() => {
    if (!autoSkipNotice) return;
    const timer = setTimeout(() => {
      setAutoSkipNotice(null);
    }, AUTO_SKIP_NOTICE_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [autoSkipNotice]);

  const undoAutoSkip = () => {
    const video = videoRef.current;
    if (video && autoSkipNotice) video.currentTime = autoSkipNotice.fromSec;
    setAutoSkipNotice(null);
  };

  const toggleAutoNext = () => {
    updatePrefs({ autoplayNext: !prefs.autoplayNext });
  };

  const autoSkipOn = prefs.autoSkipIntro && prefs.autoSkipOutro;
  const toggleAutoSkip = () => {
    const next = !autoSkipOn;
    updatePrefs({ autoSkipIntro: next, autoSkipOutro: next });
  };

  useEffect(() => {
    // Keep subtitles off until the user picks one (or playback starts and we
    // optionally enable the default). Auto-enabling at attach time races the
    // subtitle CDN warm against the first video segments.
    subtitleChosenRef.current = false;
    if (!subtitleTracks?.length) {
      setActiveSubtitleLabel(null);
      return;
    }
    setActiveSubtitleLabel(null);
  }, [subtitleTracks, streamRevision]);

  // Enable default subtitles after playback starts — do not wrap onPlaying
  // (unstable inline handlers remount HlsVideo and flicker on cursor move).
  useEffect(() => {
    if (!playUrl || !subtitleTracks?.length) return;
    const video = videoRef.current;
    if (!video) return;

    const onPlaying = () => {
      // Only until the user has chosen: turning subtitles off must stick.
      if (subtitleChosenRef.current) return;
      setActiveSubtitleLabel((current) => {
        if (current != null) return current;
        return (
          subtitleTracks.find((track) => track.default)?.label ?? subtitleTracks[0]?.label ?? null
        );
      });
    };

    video.addEventListener("playing", onPlaying);
    return () => {
      video.removeEventListener("playing", onPlaying);
    };
  }, [playUrl, streamRevision, subtitleTracks, videoRef]);

  const clearHideControlsTimer = () => {
    if (hideControlsTimerRef.current != null) {
      clearTimeout(hideControlsTimerRef.current);
      hideControlsTimerRef.current = null;
    }
  };

  useEffect(() => {
    if (!playUrl || playbackError) {
      clearHideControlsTimer();
      setArePlayerControlsVisible(true);
      return;
    }

    const root = shellRef.current;
    if (!root) return;

    const controlsElement = root.querySelector<HTMLElement>(".media-controls");
    if (!controlsElement) {
      clearHideControlsTimer();
      setArePlayerControlsVisible(true);
      return;
    }

    const syncControlsVisibility = () => {
      const visible = controlsElement.hasAttribute("data-visible");
      if (visible) {
        clearHideControlsTimer();
        setArePlayerControlsVisible(true);
        return;
      }
      clearHideControlsTimer();
      hideControlsTimerRef.current = setTimeout(() => {
        hideControlsTimerRef.current = null;
        setArePlayerControlsVisible(false);
      }, 180);
    };

    syncControlsVisibility();
    const observer = new MutationObserver(syncControlsVisibility);
    observer.observe(controlsElement, {
      attributes: true,
      attributeFilter: ["data-visible"],
    });

    return () => {
      clearHideControlsTimer();
      observer.disconnect();
    };
  }, [playUrl, playbackError, streamRevision]);

  useEffect(() => {
    if (!playUrl) return;

    const syncVideoLayout = () => {
      const videoElement = videoRef.current;
      if (!videoElement) return;
      videoElement.style.width = "100%";
      videoElement.style.height = "100%";
      videoElement.style.objectFit = "contain";
    };

    const scheduleSyncVideoLayout = () => {
      requestAnimationFrame(() => {
        syncVideoLayout();
        requestAnimationFrame(syncVideoLayout);
      });
    };

    scheduleSyncVideoLayout();
    window.addEventListener("resize", scheduleSyncVideoLayout);
    document.addEventListener("fullscreenchange", scheduleSyncVideoLayout);

    return () => {
      window.removeEventListener("resize", scheduleSyncVideoLayout);
      document.removeEventListener("fullscreenchange", scheduleSyncVideoLayout);
    };
  }, [playUrl, streamRevision, videoRef]);

  const mini = useMiniPlayer();
  useWatchPartySync(videoRef, partyEpisode ?? null, `${streamRevision}:${playUrl}`);

  // I toggles the mini player, Esc leaves it.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable ||
          target.closest('[role="listbox"],[role="menu"],[role="dialog"]'))
      )
        return;
      if (event.key === "i" || event.key === "I") {
        event.preventDefault();
        setMiniPlayer(!isMiniPlayerActive());
      } else if (event.key === "Escape" && isMiniPlayerActive()) {
        event.preventDefault();
        setMiniPlayer(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Leaving the player (Back, or any navigation) restores the full window.
  useEffect(
    () => () => {
      if (isMiniPlayerActive()) setMiniPlayer(false);
    },
    []
  );

  const isPlayerUiActive =
    !playUrl ||
    Boolean(playbackError) ||
    arePlayerControlsVisible ||
    isTopChromeHovered ||
    isSettingsOpen ||
    isPartyOpen;

  return (
    <div
      ref={shellRef}
      data-player-shell
      className="relative flex flex-1 flex-col min-h-0 h-full w-full bg-black overflow-visible"
    >
      <div className="absolute inset-0 z-0 flex items-center justify-center min-h-0">
        {loadingEpisode && !playUrl ? (
          <div className="flex flex-col items-center gap-2 text-muted-foreground">
            <Loader2 className="h-10 w-10 animate-spin" />
            <span className="text-sm">
              {recoveryNote ??
                (transcodeProgress?.active ? transcodeProgress.message : "Loading stream...")}
            </span>
            {recoveryNote && transcodeProgress?.active ? (
              <span className="text-xs text-white/60">{transcodeProgress.message}</span>
            ) : null}
            {transcodeProgress?.active ? (
              <div className="w-[min(26rem,80vw)] pt-1">
                <div className="h-2 w-full overflow-hidden rounded-full bg-white/20">
                  <div
                    className="h-full bg-white/80 transition-[width] duration-300 ease-out"
                    style={{
                      width: `${Math.max(
                        0,
                        Math.min(100, transcodeProgress.progressPercent ?? 0)
                      )}%`,
                    }}
                  />
                </div>
                <div className="mt-1 text-center text-xs text-white/70">
                  {transcodeProgress.progressPercent != null
                    ? `${Math.round(transcodeProgress.progressPercent)}%`
                    : "Estimating..."}
                </div>
              </div>
            ) : null}
          </div>
        ) : streamError && !playUrl ? (
          <div className="flex max-w-md flex-col items-center gap-3 px-4 text-center">
            <p className="text-base font-medium text-white">
              {streamErrorInfo?.title ?? "Couldn't load this episode"}
            </p>
            <p className="text-sm text-white/70">{streamErrorInfo?.detail ?? streamError}</p>
            <div className="flex flex-wrap justify-center gap-2 pt-1">
              {nextSourceLabel && onTryNextSource ? (
                <Button
                  type="button"
                  size="sm"
                  disabled={sourceSwitching}
                  onClick={onTryNextSource}
                >
                  Try {nextSourceLabel}
                </Button>
              ) : null}
              <Button type="button" variant="secondary" size="sm" onClick={onRetryStream}>
                <RefreshCw className="h-4 w-4 mr-2" />
                Retry
              </Button>
              <CopyDetailsButton text={streamErrorInfo?.diagnostics ?? streamError} />
            </div>
          </div>
        ) : playUrl ? (
          <div className="oa-watch-shell relative h-full w-full min-h-0">
            <VideoJsReactPlayer
              key={streamRevision}
              videoRef={videoRef}
              src={playUrl}
              subtitleTracks={subtitleTracks}
              activeSubtitleLabel={activeSubtitleLabel}
              onSubtitleToggle={onSubtitleToggle}
              subtitleOffsetSec={subtitleOffset}
              className="absolute inset-0 h-full w-full object-contain bg-black"
              onLoadedMetadata={onLoadedMetadata}
              onPause={onPause}
              onEnded={onEnded}
              onPlaying={onPlaying}
              onError={onError}
              engineBridge={engineBridge}
            />
            <UpscalerLayer
              shellRef={shellRef}
              videoRef={videoRef}
              mode={prefs.upscaler}
              sourceKey={`${streamRevision}:${playUrl}`}
              onUnavailable={() => {
                setUpscalerError(true);
                updatePrefs({ upscaler: "off" });
              }}
              onInfo={setUpscaleInfo}
              onBusy={onUpscalerBusy}
            />
            <WatchPartyElsewhere />
            <WatchPartyReactions />
            {hotkeyBadge.badge}
            {health && health.phase !== "ok" && health.message && !playbackError ? (
              <div
                role="status"
                aria-live="polite"
                className={cn(
                  "absolute left-1/2 top-16 z-30 flex max-w-[calc(100%-2rem)] -translate-x-1/2 items-center gap-2 rounded-full border border-white/15 bg-black/75 py-1.5 pl-3 pr-1.5 text-sm text-white shadow-lg backdrop-blur-xl",
                  overlayEnterClass
                )}
              >
                {health.phase === "offline" ? (
                  <WifiOff className="h-4 w-4 shrink-0 text-white/70" />
                ) : (
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin text-white/70" />
                )}
                <span className="truncate pr-1.5">{health.message}</span>
                {health.phase === "slow" && onLowerQuality ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={onLowerQuality}
                    className="h-7 shrink-0 rounded-full px-3 text-white hover:bg-white/15 hover:text-white"
                  >
                    Lower quality
                  </Button>
                ) : null}
                {health.phase === "slow" && nextSourceLabel && onTryNextSource ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={sourceSwitching}
                    onClick={onTryNextSource}
                    className="h-7 shrink-0 rounded-full px-3 text-white hover:bg-white/15 hover:text-white"
                  >
                    Try {nextSourceLabel}
                  </Button>
                ) : null}
              </div>
            ) : null}
            {suggestFrameReuse && !playbackError ? (
              <div
                role="status"
                className={cn(
                  "absolute bottom-20 left-6 z-30 w-80 max-w-[calc(100%-3rem)] rounded-xl border border-white/20 bg-black/75 p-4 text-white shadow-2xl backdrop-blur-2xl",
                  overlayEnterClass
                )}
              >
                <p className="text-sm font-medium">Your graphics card is working hard</p>
                <p className="mt-1 text-xs leading-relaxed text-white/70">
                  Skip repeated frames to upscale only new drawings. Anime repeats most of them for
                  2 or 3 frames, so the picture stays the same.
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => {
                      updatePrefs({ frameReuse: true });
                      setSuggestFrameReuse(false);
                    }}
                  >
                    Turn on
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setSuggestFrameReuse(false)}
                    className="text-white/80 hover:bg-white/10 hover:text-white"
                  >
                    Not now
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      updatePrefs({ frameReuseNoAsk: true });
                      setSuggestFrameReuse(false);
                    }}
                    className="text-white/60 hover:bg-white/10 hover:text-white"
                  >
                    Don&apos;t ask again
                  </Button>
                </div>
              </div>
            ) : null}
            {autoSkipNotice && autoNextSecondsLeft == null && !playbackError ? (
              <div
                key={`notice-${autoSkipNotice.fromSec}`}
                role="status"
                className={cn(
                  "absolute bottom-20 right-6 z-30 flex items-center gap-3 rounded-full border border-white/20 bg-black/70 py-1.5 pl-4 pr-1.5 text-sm text-white shadow-lg backdrop-blur-xl",
                  overlayEnterClass
                )}
              >
                <FastForward className="h-4 w-4 text-white/70" />
                <span>{SKIPPED_LABELS[autoSkipNotice.kind]}</span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={undoAutoSkip}
                  className="h-7 rounded-full px-3 text-white hover:bg-white/15 hover:text-white"
                >
                  Watch it
                </Button>
              </div>
            ) : null}
            {activeSkipSegment &&
            !autoSkipNotice &&
            autoNextSecondsLeft == null &&
            !playbackError ? (
              <div
                key={`skip-${activeSkipSegment.startSec}`}
                className={cn("absolute bottom-20 right-6 z-30", overlayEnterClass)}
              >
                <Button
                  type="button"
                  variant="ghost"
                  onClick={skipActiveSegment}
                  className={overlayButtonClass}
                >
                  <FastForward className="h-4 w-4" />
                  {SKIP_LABELS[activeSkipSegment.kind]}
                </Button>
              </div>
            ) : null}
            {autoNextSecondsLeft != null && nextEpisode != null && !playbackError ? (
              <div
                className={cn(
                  "absolute bottom-20 right-6 z-30 flex w-72 flex-col gap-3 overflow-hidden rounded-xl border border-white/20 bg-black/70 p-4 text-white shadow-2xl backdrop-blur-2xl",
                  overlayEnterClass
                )}
              >
                <span className="text-sm">
                  Episode {nextEpisode} starts in {autoNextSecondsLeft}s
                </span>
                {/* Drains over the countdown so the remaining time reads at a glance. */}
                <div className="absolute inset-x-0 bottom-0 h-0.5 bg-white/10">
                  <div
                    className="h-full origin-left bg-white/80 motion-reduce:hidden"
                    style={{
                      animation: `oa-drain ${AUTO_NEXT_COUNTDOWN_SEC}s linear forwards`,
                    }}
                  />
                </div>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setAutoNextSecondsLeft(null);
                      onPlayNextEpisode?.();
                    }}
                    className={overlayButtonClass}
                  >
                    <SkipForward className="h-4 w-4" />
                    Play now
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setAutoNextSecondsLeft(null);
                    }}
                    className="h-9 px-4 text-white/80 hover:bg-white/10 hover:text-white"
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            ) : null}
            {playbackError ? (
              <div
                role="alert"
                className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-3 bg-black/85 px-4 text-center"
              >
                <p className="max-w-md text-base font-medium text-white">
                  {playbackFailure?.title ?? playbackError}
                </p>
                {playbackFailure?.detail ? (
                  <p className="max-w-md text-sm text-white/70">{playbackFailure.detail}</p>
                ) : null}
                <div className="flex flex-wrap justify-center gap-2 pt-1">
                  {nextSourceLabel && onTryNextSource ? (
                    <Button
                      type="button"
                      size="sm"
                      disabled={loadingEpisode || sourceSwitching}
                      onClick={onTryNextSource}
                    >
                      Try {nextSourceLabel}
                    </Button>
                  ) : null}
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={loadingEpisode}
                    onClick={onRetryStream}
                  >
                    {loadingEpisode ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <>
                        <RefreshCw className="h-4 w-4 mr-2" />
                        Reload stream
                      </>
                    )}
                  </Button>
                  <CopyDetailsButton text={playbackFailure?.diagnostics ?? playbackError} />
                </div>
              </div>
            ) : null}
          </div>
        ) : (
          <div className="flex flex-col items-center gap-2 text-muted-foreground px-4 text-center">
            <span className="text-sm">Select an episode to play</span>
          </div>
        )}
      </div>

      {mini ? (
        // Mini player bar: drag it to move the window; the button restores it.
        <div
          className={cn(
            "oa-mini-bar absolute inset-x-0 top-0 z-20 flex items-center gap-2 bg-gradient-to-b from-black/80 to-transparent py-1.5 pl-3 pr-1.5 text-white transition-opacity duration-200",
            isPlayerUiActive ? "opacity-100" : "opacity-0"
          )}
        >
          <span className="min-w-0 flex-1 truncate text-xs font-medium text-white/90">
            {displayName}
            {currentEpisode ? (
              <span className="font-normal text-white/60"> · Episode {currentEpisode}</span>
            ) : null}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => setMiniPlayer(false)}
            aria-label="Back to full size"
            title="Back to full size (I)"
            className="h-7 w-7 shrink-0 text-white hover:bg-white/15 hover:text-white"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      ) : null}

      <div
        className={cn(
          "absolute inset-x-0 top-0 z-20 flex items-center gap-3 px-4 py-3 bg-gradient-to-b from-black/80 via-black/45 to-transparent text-white transition-opacity duration-200",
          isPlayerUiActive ? "opacity-100" : "opacity-0 pointer-events-none",
          mini && "hidden"
        )}
        onMouseEnter={() => {
          setIsTopChromeHovered(true);
        }}
        onMouseLeave={() => {
          setIsTopChromeHovered(false);
        }}
      >
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={onBack}
          aria-label="Back"
          className="text-white hover:bg-white/15 hover:text-white shrink-0"
        >
          <ArrowLeft className="h-5 w-5" />
        </Button>
        <span className="text-sm font-medium truncate flex-1 min-w-0">
          {showLoading && !hasShowDetails ? (
            <span className="inline-flex items-center gap-2 text-white/80 font-normal">
              <Loader2 className="h-4 w-4 animate-spin shrink-0" />
              Loading show...
            </span>
          ) : (
            `${displayName} · Episode ${currentEpisode} (${isDub ? "Dub" : "Sub"})`
          )}
        </span>
        {showError && !hasShowDetails ? (
          <span className="text-xs text-red-300 shrink-0 max-w-[200px] truncate" title={showError}>
            {showError}
          </span>
        ) : null}

        <div className="flex items-center gap-2 shrink-0">
          {nextEpisode != null && onPlayNextEpisode ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onPlayNextEpisode}
              disabled={loadingEpisode}
              title={`Play episode ${nextEpisode}`}
              className="h-8 border border-white/25 bg-white/[0.12] px-3 text-white shadow-sm backdrop-blur-xl hover:bg-white/[0.18] hover:text-white shrink-0 text-xs gap-1.5"
            >
              <SkipForward className="h-3.5 w-3.5" />
              <span>Next</span>
            </Button>
          ) : null}
          {playUrl ? (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => setMiniPlayer(true)}
              aria-label="Mini player"
              title="Mini player (I)"
              className="h-8 w-8 shrink-0 border border-white/25 bg-white/[0.12] p-0 text-white shadow-sm hover:bg-white/[0.18] hover:text-white"
            >
              <PictureInPicture2 className="h-3.5 w-3.5" />
            </Button>
          ) : null}
          {playUrl && partyEpisode ? (
            <WatchPartyButton open={isPartyOpen} onOpenChange={setIsPartyOpen} />
          ) : null}
          {onDownload ? (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={onDownload}
              disabled={loadingEpisode || !playUrl || isDownloading || isDownloaded}
              className={cn(barIconClass, "disabled:opacity-100")}
              title={
                isDownloading ? "Downloading..." : isDownloaded ? "Downloaded" : "Download episode"
              }
              aria-label={
                isDownloading ? "Downloading" : isDownloaded ? "Downloaded" : "Download episode"
              }
            >
              {isDownloading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : isDownloaded ? (
                <CheckCircle2 className="h-3.5 w-3.5 text-green-400" />
              ) : (
                <Download className="h-3.5 w-3.5" />
              )}
            </Button>
          ) : null}
          <Popover open={isSettingsOpen} onOpenChange={setIsSettingsOpen}>
            <PopoverTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                disabled={!playUrl}
                className={cn(
                  barIconClass,
                  prefs.upscaler !== "off" && "border-[hsl(var(--volt))]/70 text-[hsl(var(--volt))]"
                )}
                title="Player settings"
                aria-label="Player settings"
              >
                <Settings2 className="h-3.5 w-3.5" />
              </Button>
            </PopoverTrigger>
            <PopoverContent
              side="bottom"
              align="end"
              className="w-[22rem] border-white/15 bg-black/90 p-0 text-white"
            >
              <div
                role="tablist"
                aria-label="Player settings"
                className="flex gap-1 border-b border-white/10 p-1.5"
              >
                {SETTINGS_TABS.filter(
                  (tab) => tab.id !== "subtitles" || (subtitleTracks?.length ?? 0) > 0
                )
                  .filter((tab) => tab.id !== "upscaler" || isUpscalerSupported())
                  .map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={settingsTabShown === tab.id}
                      onClick={() => setSettingsTab(tab.id)}
                      className={cn(
                        "flex-1 rounded-md px-2 py-1.5 text-xs transition-colors",
                        settingsTabShown === tab.id
                          ? "bg-white/15 text-white"
                          : "text-white/60 hover:bg-white/10 hover:text-white"
                      )}
                    >
                      {tab.label}
                    </button>
                  ))}
              </div>
              <div className="max-h-[min(28rem,60vh)] space-y-4 overflow-y-auto p-4">
                {settingsTabShown === "playback" ? (
                  <>
                    {sources && sources.length > 1 && onSourceSelect ? (
                      <SettingRow label="Source">
                        <Select
                          value={activeSourceId ?? undefined}
                          onValueChange={onSourceSelect}
                          disabled={loadingEpisode || sourceSwitching}
                        >
                          <SelectTrigger className={cn(watchSelectTriggerClass, "w-40")}>
                            {sourceSwitching ? (
                              <span className="flex items-center gap-2">
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                Switching...
                              </span>
                            ) : (
                              <SelectValue placeholder="Source" />
                            )}
                          </SelectTrigger>
                          <SelectContent className={watchSelectContentClass}>
                            {sources.map((source) => (
                              <SelectItem
                                key={source.id}
                                value={source.id}
                                className={watchSelectItemClass}
                              >
                                {source.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </SettingRow>
                    ) : null}
                    {streamQualities && streamQualities.length > 1 && onQualitySelect ? (
                      <SettingRow label="Quality">
                        <Select
                          value={selectedQuality ?? streamQualities[0]?.id}
                          onValueChange={onQualitySelect}
                          disabled={loadingEpisode || !playUrl}
                        >
                          <SelectTrigger className={cn(watchSelectTriggerClass, "w-40")}>
                            <SelectValue placeholder="Quality" />
                          </SelectTrigger>
                          <SelectContent className={watchSelectContentClass}>
                            {streamQualities.map((quality) => (
                              <SelectItem
                                key={quality.id}
                                value={quality.id}
                                className={watchSelectItemClass}
                              >
                                {quality.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </SettingRow>
                    ) : null}
                    <SpeedSlider
                      value={speed}
                      onChange={(rate) => {
                        const video = videoRef.current;
                        if (video) video.playbackRate = rate;
                      }}
                    />
                    <SettingSwitch
                      label="Skip intros and outros"
                      hint="Saved for all shows."
                      checked={autoSkipOn}
                      onChange={toggleAutoSkip}
                    />
                    {nextEpisode != null && onPlayNextEpisode ? (
                      <SettingSwitch
                        label="Play next episode automatically"
                        checked={autoNextEnabled}
                        onChange={toggleAutoNext}
                      />
                    ) : null}
                  </>
                ) : settingsTabShown === "subtitles" ? (
                  <>
                    <SettingRow label="Track">
                      <Select
                        value={activeSubtitleLabel ?? SUBTITLES_OFF_VALUE}
                        onValueChange={(value) => {
                          subtitleChosenRef.current = true;
                          setActiveSubtitleLabel(value === SUBTITLES_OFF_VALUE ? null : value);
                        }}
                        disabled={loadingEpisode || !playUrl}
                      >
                        <SelectTrigger className={cn(watchSelectTriggerClass, "w-40")}>
                          <SelectValue placeholder="Subtitles" />
                        </SelectTrigger>
                        <SelectContent className={watchSelectContentClass}>
                          <SelectItem value={SUBTITLES_OFF_VALUE} className={watchSelectItemClass}>
                            Off
                          </SelectItem>
                          {(subtitleTracks ?? []).map((track) => (
                            <SelectItem
                              key={`${track.srclang}:${track.label}`}
                              value={track.label}
                              className={watchSelectItemClass}
                            >
                              {track.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </SettingRow>
                    <SubtitleOptionRow
                      label="Size"
                      options={SUBTITLE_SIZES}
                      value={subtitlePrefs.size}
                      onChange={(size) => updateSubtitlePrefs({ size })}
                    />
                    <div className="space-y-1.5">
                      <p className="text-xs text-white/60">Colour</p>
                      <div className="flex gap-2">
                        {SUBTITLE_COLORS.map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            title={c.label}
                            aria-label={c.label}
                            aria-pressed={subtitlePrefs.color === c.id}
                            onClick={() => updateSubtitlePrefs({ color: c.id })}
                            className={cn(
                              "h-7 w-7 rounded-full border-2 transition-transform",
                              subtitlePrefs.color === c.id
                                ? "scale-110 border-white"
                                : "border-white/20 hover:border-white/50"
                            )}
                            style={{ backgroundColor: c.css }}
                          />
                        ))}
                      </div>
                    </div>
                    <SubtitleOptionRow
                      label="Background"
                      options={SUBTITLE_BACKGROUNDS}
                      value={subtitlePrefs.background}
                      onChange={(background) => updateSubtitlePrefs({ background })}
                    />
                    <div className="space-y-1.5">
                      <p className="text-xs text-white/60">Timing (this show)</p>
                      <div className="flex items-center gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-7 px-2 text-xs text-white hover:bg-white/15 hover:text-white"
                          onClick={() => changeSubtitleOffset(subtitleOffset - 0.5)}
                        >
                          −0.5s
                        </Button>
                        <span className="min-w-[4.5rem] text-center font-mono text-sm tabular-nums">
                          {subtitleOffset > 0 ? "+" : ""}
                          {subtitleOffset.toFixed(1)}s
                        </span>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-7 px-2 text-xs text-white hover:bg-white/15 hover:text-white"
                          onClick={() => changeSubtitleOffset(subtitleOffset + 0.5)}
                        >
                          +0.5s
                        </Button>
                        {subtitleOffset !== 0 ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="ml-auto h-7 px-2 text-xs text-white/70 hover:bg-white/15 hover:text-white"
                            onClick={() => changeSubtitleOffset(0)}
                          >
                            Reset
                          </Button>
                        ) : null}
                      </div>
                      <p className="text-[11px] text-white/50">
                        Subtitles too early? Add time. Too late? Remove time.
                      </p>
                    </div>
                  </>
                ) : (
                  <UpscalerOptions
                    info={upscaleInfo}
                    error={upscalerError}
                    onModeChange={() => setUpscalerError(false)}
                  />
                )}
              </div>
            </PopoverContent>
          </Popover>
        </div>
      </div>
    </div>
  );
}

type SettingsTab = "playback" | "subtitles" | "upscaler";
const SETTINGS_TABS: Array<{ id: SettingsTab; label: string }> = [
  { id: "playback", label: "Playback" },
  { id: "subtitles", label: "Subtitles" },
  { id: "upscaler", label: "Upscaler" },
];
const barIconClass =
  "h-8 w-8 shrink-0 border border-white/25 bg-white/[0.12] p-0 text-white shadow-sm hover:bg-white/[0.18] hover:text-white";

/** Label on the left, control on the right. */
function SettingRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-sm text-white/80">{label}</span>
      {children}
    </div>
  );
}

const SPEED_MIN = 0.25;
const SPEED_MAX = 2;
const SPEED_STEP = 0.05;
/** Marks under the slider; each one is a button that jumps to that speed. */
const SPEED_MARKS = [0.5, 1, 1.5, 2];

function formatSpeed(rate: number): string {
  return `${Number(rate.toFixed(2))}x`;
}

/**
 * Playback speed as a slider (0.25x to 2x, in 0.05 steps), with quick marks
 * and the current value. Saved per show by the ratechange listener.
 */
function SpeedSlider({ value, onChange }: { value: number; onChange: (rate: number) => void }) {
  const clamped = Math.min(SPEED_MAX, Math.max(SPEED_MIN, value));
  const percent = ((clamped - SPEED_MIN) / (SPEED_MAX - SPEED_MIN)) * 100;
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-3">
        <label htmlFor="oa-speed" className="text-sm text-white/80">
          Speed
        </label>
        <span className="text-sm tabular-nums text-white">{formatSpeed(value)}</span>
      </div>
      <input
        id="oa-speed"
        type="range"
        min={SPEED_MIN}
        max={SPEED_MAX}
        step={SPEED_STEP}
        value={clamped}
        onChange={(e) => onChange(Number(e.target.value))}
        aria-valuetext={formatSpeed(value)}
        className="oa-speed-slider w-full"
        style={{ ["--fill" as string]: `${percent}%` }}
      />
      <div className="relative h-4">
        {SPEED_MARKS.map((mark) => (
          <button
            key={mark}
            type="button"
            onClick={() => onChange(mark)}
            className={cn(
              "absolute -translate-x-1/2 rounded px-1 text-[11px] tabular-nums transition-colors",
              Math.abs(value - mark) < 0.001 ? "text-white" : "text-white/45 hover:text-white"
            )}
            style={{ left: `${((mark - SPEED_MIN) / (SPEED_MAX - SPEED_MIN)) * 100}%` }}
          >
            {formatSpeed(mark)}
          </button>
        ))}
      </div>
    </div>
  );
}

/** On/off row with a small switch. */
function SettingSwitch({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={onChange}
      className="flex w-full items-center justify-between gap-3 text-left"
    >
      <span className="min-w-0">
        <span className="block text-sm text-white/80">{label}</span>
        {hint ? <span className="block text-[11px] text-white/45">{hint}</span> : null}
      </span>
      <span
        aria-hidden
        className={cn(
          "relative h-5 w-9 shrink-0 rounded-full transition-colors",
          checked ? "bg-[hsl(var(--volt))]" : "bg-white/20"
        )}
      >
        <span
          className={cn(
            "absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform",
            checked ? "translate-x-[1.125rem] bg-black" : "translate-x-0.5"
          )}
        />
      </span>
    </button>
  );
}

/** Segmented choice used in the subtitle settings. */
function SubtitleOptionRow<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: Array<{ id: T; label: string }>;
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div className="space-y-1.5">
      <p className="text-xs text-white/60">{label}</p>
      <div className="flex rounded-lg border border-white/15 p-0.5">
        {options.map((option) => (
          <button
            key={option.id}
            type="button"
            aria-pressed={value === option.id}
            onClick={() => onChange(option.id)}
            className={cn(
              "flex-1 rounded-md px-2 py-1 text-xs transition-colors",
              value === option.id
                ? "bg-white text-black"
                : "text-white/75 hover:bg-white/10 hover:text-white"
            )}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Copies a failure's details for a bug report; says "Copied" for a moment. */
function CopyDetailsButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      onClick={() => {
        void navigator.clipboard
          .writeText(text)
          .then(() => setCopied(true))
          .catch(() => undefined);
      }}
      className="text-white/70 hover:bg-white/10 hover:text-white"
    >
      {copied ? <Check className="mr-2 h-4 w-4" /> : <ClipboardCopy className="mr-2 h-4 w-4" />}
      {copied ? "Copied" : "Copy details"}
    </Button>
  );
}
