import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "react-router-dom";

import { DisabledStreamProviderDialog } from "@/renderer/components/disabled-stream-provider-dialog";
import type { PlayerSubtitleTrack } from "@/renderer/components/player/videojs-react-player";
import {
  WatchEpisodeSidebar,
  buildWatchSidebarEpisodes,
} from "@/renderer/components/player/watch-episode-sidebar";
import { WatchVideoPlayerShell } from "@/renderer/components/player/watch-video-player-shell";
import { Button } from "@/renderer/components/ui/button";
import { useGoBack } from "@/renderer/hooks/use-go-back";
import { usePlaybackHealth } from "@/renderer/hooks/use-playback-health";
import {
  type FailureReport,
  type PlaybackDelivery,
  describePlaybackFailure,
  describeStreamLookupError,
} from "@/renderer/lib/playback-recovery";
import { PlayerEngineBridge } from "@/renderer/lib/player-engine-bridge";
import { usePlayerPreferences, watchedRatio } from "@/renderer/lib/player-preferences";
import type { PartyEpisode } from "@/renderer/lib/watch-party";
import type { DownloadItem } from "@/shared/download-types";
import type { SkipTimeSegment } from "@/shared/skip-times-types";
import {
  STREAM_PROVIDER_LABELS,
  type StreamProviderName,
  getEnabledStreamProviders,
  isHistoryProviderDisabled,
} from "@/shared/stream-providers";
import type { AniListMediaListStatus, Episode, HistoryEntry } from "@/shared/types";
import { isHlsPlaylistUrl } from "@/shared/utils/hls-url";

import { type RichShowDetails, useShowDetails } from "../hooks/use-show-details";

/** When each playback event was last logged, so a flapping stream can't flood the log. */
const lastPlaybackLogAt = new Map<string, number>();

/**
 * Playback problems and what MUX did about them go to the app log in every
 * build (Settings > Open logs), so a report can say what really happened.
 */
function logPlaybackEvent(event: string, meta?: Record<string, unknown>): void {
  const key = `${event}:${String(meta?.code ?? "")}`;
  const now = Date.now();
  if (now - (lastPlaybackLogAt.get(key) ?? 0) < 2_000) return;
  lastPlaybackLogAt.set(key, now);
  const suffix = meta ? ` ${JSON.stringify(meta)}` : "";
  console.warn(`[watch-playback] ${event}${suffix}`);
}

/** 282 -> "4:42"; 4000 -> "1:06:40". */
function formatClock(totalSec: number): string {
  const total = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = String(total % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

function subtitleLangCode(label: string): string {
  const paren = /\(([A-Za-z]{2,3})\)\s*$/.exec(label);
  if (paren?.[1]) return paren[1].toLowerCase();
  if (/english/i.test(label)) return "en";
  if (/arabic/i.test(label)) return "ar";
  if (/french/i.test(label)) return "fr";
  if (/german/i.test(label)) return "de";
  if (/italian/i.test(label)) return "it";
  if (/spanish|castilian/i.test(label)) return "es";
  if (/portuguese/i.test(label)) return "pt";
  if (/russian/i.test(label)) return "ru";
  if (/polish/i.test(label)) return "pl";
  return "und";
}

function proxySubtitleTracks(
  base: string,
  referer: string,
  subtitles: Array<{ url: string; language: string; format: string; default?: boolean }> | undefined
): PlayerSubtitleTrack[] {
  if (!subtitles?.length) return [];
  return subtitles.map((track) => ({
    src: `${base}/stream?url=${encodeURIComponent(track.url)}&referer=${encodeURIComponent(referer)}`,
    label: track.language,
    srclang: subtitleLangCode(track.language),
    default: track.default === true,
  }));
}

function buildWatchHistoryEntry(
  episode: Episode,
  ep: string,
  provider: HistoryEntry["provider"],
  showDetails: RichShowDetails | null,
  mode: Episode["mode"]
): HistoryEntry {
  const index = Number(ep);
  const richList = showDetails?.episodes[mode] ?? [];
  const rich = richList.find((e) => e.index === index);
  const thumb =
    rich?.thumbnail ?? showDetails?.coverImage ?? showDetails?.bannerImage ?? episode.thumbnail;

  return {
    id: `${provider}:${episode.id || episode.providerId}-${ep}`,
    provider,
    episode: {
      ...episode,
      index,
      title: {
        english: showDetails?.title.english ?? episode.title.english,
        romanji: showDetails?.title.romaji ?? episode.title.romanji,
        native: showDetails?.title.native ?? episode.title.native,
      },
      thumbnail: thumb,
      mode,
    },
    currentDurationMs: 0,
    totalDurationMs: 0,
    timestamp: Date.now(),
  };
}

/** Drops Electron's "Error invoking remote method '...': Error:" prefix. */
function ipcErrorText(message: string): string {
  return message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "");
}

interface WatchState {
  episode: Episode;
  /** Saved position from Continue watching (ms). */
  resumeFromMs?: number;
  /** Optional stream provider override for this watch session only. */
  providerOverride?: HistoryEntry["provider"];
}

export function WatchPage() {
  const location = useLocation();
  const goBack = useGoBack();
  const state = location.state as WatchState | null;
  const resumeFromMs = state?.resumeFromMs;
  const streamProviderOverride = state?.providerOverride;
  const disabledHistoryProvider =
    streamProviderOverride && isHistoryProviderDisabled(streamProviderOverride)
      ? streamProviderOverride
      : null;

  const [playUrl, setPlayUrl] = useState<string>("");
  /** Bumps when a new stream URL is ready so the <video> remounts (retry after errors). */
  const [streamRevision, setStreamRevision] = useState(0);
  const [subtitleTracks, setSubtitleTracks] = useState<PlayerSubtitleTrack[]>([]);
  const [streamQualities, setStreamQualities] = useState<
    Array<{ id: string; label: string; height?: number; bandwidth?: number }>
  >([]);
  const [selectedQuality, setSelectedQuality] = useState<string | null>(null);
  const [playbackError, setPlaybackError] = useState<string | null>(null);
  const [downloadItem, setDownloadItem] = useState<DownloadItem | null>(null);
  const [loadingEpisode, setLoadingEpisode] = useState(false);
  const [transcodeProgress, setTranscodeProgress] = useState<{
    active: boolean;
    progressPercent: number | null;
    message: string;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Duration of the loaded stream; null until metadata loads. */
  const [videoDurationSec, setVideoDurationSec] = useState<number | null>(null);
  const episode = state?.episode;

  const {
    details: showDetails,
    episodesByMode,
    loading: showLoading,
    error: showError,
  } = useShowDetails(
    disabledHistoryProvider ? undefined : episode?.id,
    disabledHistoryProvider ? undefined : episode?.providerId,
    disabledHistoryProvider ? undefined : streamProviderOverride
  );

  const [currentEpisode, setCurrentEpisode] = useState<number>(() => episode?.index ?? 1);
  const [playbackMode, setPlaybackMode] = useState<Episode["mode"]>(() => episode?.mode ?? "sub");
  const playbackModeRef = useRef(playbackMode);
  playbackModeRef.current = playbackMode;

  const sidebarEpisodes = useMemo(
    () =>
      buildWatchSidebarEpisodes(
        showDetails,
        episodesByMode,
        episode?.thumbnail ?? showDetails?.coverImage ?? showDetails?.bannerImage
      ),
    [showDetails, episodesByMode, episode?.thumbnail]
  );

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const lastHistoryEntryRef = useRef<HistoryEntry | null>(null);
  /** Upstream stream URL currently being transcoded (for cancel-on-exit). */
  const activeTranscodeUrlRef = useRef<string | null>(null);
  const activeTranscodeVariantRef = useRef<string | null>(null);
  const activeStreamRef = useRef<{ url: string; referer: string } | null>(null);
  /** Seconds to seek to after the next successful load (set before reload). */
  const resumeAfterLoadRef = useRef<number | null>(null);
  /** Last known position when playback failed (for manual retry after overlay). */
  const lastPlaybackTimeRef = useRef<number | null>(null);
  /** Reaches into the player for in-place recovery (hls.js engine, fatal errors). */
  const [engineBridge] = useState(() => new PlayerEngineBridge());
  /** How the current stream plays; "compatible" goes through ffmpeg. */
  const [delivery, setDelivery] = useState<PlaybackDelivery>("direct");
  const deliveryRef = useRef(delivery);
  deliveryRef.current = delivery;
  /** Episodes (source:episode:mode) that only play through ffmpeg, learned from a failure. */
  const compatibleKeysRef = useRef(new Set<string>());
  /** The failure shown once MUX has run out of things to try. */
  const [playbackFailure, setPlaybackFailure] = useState<FailureReport | null>(null);
  /** Why the stream is loading again, for the loading screen. */
  const [recoveryNote, setRecoveryNote] = useState<string | null>(null);
  /** Stream revision when load succeeded; in-memory entry is enriched after show details load. */
  const deferredHistoryUpsertRef = useRef<{ revision: number; ep: string } | null>(null);
  const activeLoadTokenRef = useRef(0);
  const historyProviderRef = useRef<HistoryEntry["provider"]>("allanime");
  const anilistListRef = useRef<{
    mediaId: number;
    listEntryId?: number | null;
    currentStatus?: AniListMediaListStatus | null;
    totalEpisodes?: number;
  } | null>(null);
  const anilistSyncedEpisodeRef = useRef<number | null>(null);
  const incognitoRef = useRef(false);
  /**
   * Set when playing from a different source than the one the episode came from.
   * Holds that source's own ids for the show; null means the original source.
   */
  const sourceOverrideRef = useRef<{
    provider: StreamProviderName;
    id: string | null;
    providerId: string;
  } | null>(null);
  /** Provider the episode was opened with (route override or the active provider). */
  const originalProviderRef = useRef<StreamProviderName | null>(null);
  const [activeSource, setActiveSource] = useState<StreamProviderName | null>(null);
  const [sourceSwitching, setSourceSwitching] = useState(false);
  /** Sources that failed for the current episode; skipped by automatic fallback. */
  const [failedSources, setFailedSources] = useState<StreamProviderName[]>([]);

  /** The episode as the current source knows it (ids swapped after a source switch). */
  const getSourceEpisode = useCallback((): Episode | undefined => {
    const override = sourceOverrideRef.current;
    if (!episode || !override) return episode;
    return { ...episode, id: override.id ?? episode.id, providerId: override.providerId };
  }, [episode]);

  useEffect(() => {
    let cancelled = false;
    void window.privacy.getIncognito().then((enabled) => {
      if (!cancelled) {
        incognitoRef.current = enabled;
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const syncAniListProgress = useCallback(
    async (episodeNumber: number, episodeCompleted = false) => {
      if (incognitoRef.current) return;
      const ctx = anilistListRef.current;
      if (!ctx) return;
      if (!episodeCompleted && anilistSyncedEpisodeRef.current === episodeNumber) return;

      // MyAnimeList (when connected) gets the same progress; it skips by itself
      // when not signed in.
      void window.mal.syncProgress({
        anilistId: ctx.mediaId,
        episodeNumber,
        totalEpisodes: ctx.totalEpisodes ?? null,
        episodeCompleted,
      });

      try {
        const status = await window.anilist.getStatus();
        if (!status.connected) return;

        const entry = await window.anilist.syncWatchProgress({
          mediaId: ctx.mediaId,
          episodeNumber,
          totalEpisodes: ctx.totalEpisodes,
          currentStatus: ctx.currentStatus,
          listEntryId: ctx.listEntryId,
          episodeCompleted,
        });
        if (entry) {
          anilistListRef.current = {
            ...ctx,
            listEntryId: entry.id,
            currentStatus: entry.status,
          };
        }
        if (!episodeCompleted) {
          anilistSyncedEpisodeRef.current = episodeNumber;
        }
      } catch {
        // best-effort
      }
    },
    []
  );

  const syncHistoryProgress = useCallback(async (opts?: { sync?: boolean }) => {
    if (incognitoRef.current) return;
    const base = lastHistoryEntryRef.current;
    const video = videoRef.current;
    if (!base || !video) return;
    const currentMs = Math.max(0, Math.floor(video.currentTime * 1000));
    let totalMs = base.totalDurationMs;
    if (Number.isFinite(video.duration) && video.duration > 0) {
      totalMs = Math.floor(video.duration * 1000);
    }
    const next: HistoryEntry = {
      ...base,
      currentDurationMs: currentMs,
      totalDurationMs: totalMs,
      timestamp: Date.now(),
    };
    lastHistoryEntryRef.current = next;
    try {
      if (opts?.sync) {
        window.recentlyWatched.upsertSync(next);
        return;
      }
      await window.recentlyWatched.upsert(next);
    } catch {
      // best-effort
    }
  }, []);

  const applyResumeIfNeeded = useCallback((video: HTMLVideoElement) => {
    const resume = resumeAfterLoadRef.current;
    if (resume == null || resume <= 0 || Number.isNaN(resume)) return;
    resumeAfterLoadRef.current = null;
    const dur = video.duration;
    let target = resume;
    if (Number.isFinite(dur) && dur > 0) {
      target = Math.min(resume, Math.max(0, dur - 0.25));
    }
    video.currentTime = Math.max(0, target);
  }, []);

  const handleVideoPlaying = useCallback(() => {
    setRecoveryNote(null);
  }, []);

  const handleVideoPause = useCallback(() => {
    void syncHistoryProgress();
  }, [syncHistoryProgress]);

  /** `<show>:<episode>` already marked watched (at the threshold), so it's done once. */
  const watchedMarkedRef = useRef<string | null>(null);
  /** Current show title, read by effects declared above `displayName`. */
  const displayNameRef = useRef("");

  const handleVideoEnded = useCallback(() => {
    void syncHistoryProgress();
    const key = `${episode?.id ?? ""}:${currentEpisode}`;
    if (watchedMarkedRef.current === key) return;
    watchedMarkedRef.current = key;
    void syncAniListProgress(currentEpisode, true);
  }, [syncHistoryProgress, syncAniListProgress, currentEpisode, episode?.id]);

  const handleVideoLoadedMetadata = useCallback<React.ReactEventHandler<HTMLVideoElement>>(
    (e) => {
      const duration = e.currentTarget.duration;
      setVideoDurationSec(Number.isFinite(duration) && duration > 0 ? Math.round(duration) : null);
      applyResumeIfNeeded(e.currentTarget);
      void syncHistoryProgress();
    },
    [applyResumeIfNeeded, syncHistoryProgress]
  );

  const loadStream = useCallback(
    async (ep: string, opts?: { resumeFrom?: number | null; mode?: Episode["mode"] }) => {
      if (!episode?.providerId || !ep) return;
      const mode = opts?.mode ?? playbackModeRef.current;
      playbackModeRef.current = mode;
      setPlaybackMode(mode);
      activeLoadTokenRef.current += 1;
      const loadToken = activeLoadTokenRef.current;
      setCurrentEpisode(Number(ep));
      setPlayUrl("");
      setVideoDurationSec(null);
      lastHistoryEntryRef.current = null;
      if (opts?.resumeFrom != null && opts.resumeFrom > 0) {
        resumeAfterLoadRef.current = opts.resumeFrom;
      } else {
        resumeAfterLoadRef.current = null;
      }
      setLoadingEpisode(true);
      setTranscodeProgress(null);
      setError(null);
      setPlaybackError(null);
      setPlaybackFailure(null);
      // A recovery sets its own note right after calling this.
      setRecoveryNote(null);
      setSubtitleTracks([]);
      setStreamQualities([]);
      setSelectedQuality(null);
      activeStreamRef.current = null;
      const previousTranscodeUrl = activeTranscodeUrlRef.current;
      const previousTranscodeVariant = activeTranscodeVariantRef.current;
      if (previousTranscodeUrl) {
        activeTranscodeUrlRef.current = null;
        activeTranscodeVariantRef.current = null;
        void window.streamProvider.cancelTranscodedStream(
          previousTranscodeUrl,
          previousTranscodeVariant
        );
      }
      try {
        // Record the source before fetching, so a failure is attributed to it.
        const attemptedProvider =
          sourceOverrideRef.current?.provider ??
          streamProviderOverride ??
          (await window.streamProvider.getActiveProvider());
        if (!sourceOverrideRef.current && originalProviderRef.current == null) {
          originalProviderRef.current = attemptedProvider;
        }
        setActiveSource(attemptedProvider);
        const {
          url,
          referer,
          subtitles,
          qualities,
          selectedQuality: defaultQuality,
          anilistMediaId,
        } = await window.streamProvider.getStreamUrl(
          sourceOverrideRef.current ? sourceOverrideRef.current.id : episode.id,
          sourceOverrideRef.current?.providerId ?? episode.providerId,
          ep,
          mode,
          sourceOverrideRef.current?.provider ?? streamProviderOverride
        );
        if (anilistMediaId != null && Number.isInteger(anilistMediaId) && anilistMediaId > 0) {
          const prev = anilistListRef.current;
          if (prev?.mediaId !== anilistMediaId) {
            anilistListRef.current = { mediaId: anilistMediaId };
          }
        }
        historyProviderRef.current = attemptedProvider;
        const base = await window.streamProvider.getStreamProxyBaseUrl();
        setSubtitleTracks(proxySubtitleTracks(base, referer, subtitles));
        const qualityOptions = qualities ?? [];
        const variant =
          (defaultQuality && qualityOptions.some((q) => q.id === defaultQuality)
            ? defaultQuality
            : qualityOptions[0]?.id) ?? null;
        setStreamQualities(qualityOptions);
        setSelectedQuality(variant);
        activeStreamRef.current = { url, referer };
        // HLS plays directly: fast start, instant seeking. Compatible playback
        // (ffmpeg) is only for episodes that already failed that way.
        const isHls = isHlsPlaylistUrl(url);
        const shouldTranscode =
          isHls && compatibleKeysRef.current.has(`${attemptedProvider}:${ep}:${mode}`);
        setDelivery(shouldTranscode ? "compatible" : isHls ? "direct" : "file");
        if (shouldTranscode) {
          activeTranscodeUrlRef.current = url;
          activeTranscodeVariantRef.current = variant;
          setTranscodeProgress({
            active: true,
            progressPercent: 0,
            message: "Connecting to stream...",
          });

          let stopPolling = false;
          const pollProgress = async () => {
            try {
              const next = await window.streamProvider.getTranscodeProgress(url, variant);
              if (stopPolling || activeLoadTokenRef.current !== loadToken) return;
              setTranscodeProgress({
                active: next.state === "running" || next.state === "idle",
                progressPercent: next.progressPercent,
                message: next.message || "Transcoding video...",
              });
            } catch {
              // best-effort
            }
          };

          await pollProgress();
          const progressInterval = setInterval(() => {
            void pollProgress();
          }, 500);
          try {
            await window.streamProvider.prepareTranscodedStream(url, referer, variant);
          } finally {
            stopPolling = true;
            clearInterval(progressInterval);
          }
          if (activeLoadTokenRef.current !== loadToken) {
            if (activeTranscodeUrlRef.current === url) {
              activeTranscodeUrlRef.current = null;
              activeTranscodeVariantRef.current = null;
              void window.streamProvider.cancelTranscodedStream(url, variant);
            }
            return;
          }
          setTranscodeProgress({
            active: false,
            progressPercent: 100,
            message: "Ready to play",
          });
        }

        const variantQuery =
          variant && variant.trim() ? `&variant=${encodeURIComponent(variant.trim())}` : "";
        const urlWithProxy = shouldTranscode
          ? `${base}/transcode/playlist.m3u8?url=${encodeURIComponent(url)}&referer=${encodeURIComponent(referer)}${variantQuery}`
          : isHlsPlaylistUrl(url)
            ? `${base}/stream/playlist.m3u8?url=${encodeURIComponent(url)}&referer=${encodeURIComponent(referer)}${variantQuery}`
            : `${base}/stream?url=${encodeURIComponent(url)}&referer=${encodeURIComponent(referer)}`;
        if (activeLoadTokenRef.current !== loadToken) return;
        setPlayUrl(urlWithProxy);
        setStreamRevision((r) => {
          const next = r + 1;
          deferredHistoryUpsertRef.current = { revision: next, ep };
          return next;
        });
        lastHistoryEntryRef.current = buildWatchHistoryEntry(
          getSourceEpisode() ?? episode,
          ep,
          historyProviderRef.current,
          null,
          mode
        );
      } catch (err) {
        if (activeLoadTokenRef.current !== loadToken) return;
        setError(err instanceof Error ? ipcErrorText(err.message) : "Failed to load stream");
      } finally {
        if (activeLoadTokenRef.current === loadToken) {
          setLoadingEpisode(false);
          setTranscodeProgress(null);
        }
      }
    },
    [episode, streamProviderOverride, getSourceEpisode]
  );

  const sourceLabel = activeSource ? STREAM_PROVIDER_LABELS[activeSource] : null;
  /** Text for "Copy details": enough to understand a report, without any stream links. */
  const describeSituation = (problem: string): string => {
    const video = videoRef.current;
    const at = video && Number.isFinite(video.currentTime) ? formatClock(video.currentTime) : "-";
    const length = video && Number.isFinite(video.duration) ? formatClock(video.duration) : "-";
    return [
      `Show: ${displayNameRef.current || "-"}`,
      `Episode: ${currentEpisode} (${playbackMode})`,
      `Source: ${sourceLabel ?? "-"}`,
      `Playback: ${deliveryRef.current}`,
      `Problem: ${problem}`,
      `Position: ${at} of ${length}`,
      `Online: ${navigator.onLine ? "yes" : "no"}`,
      `Time: ${new Date().toISOString()}`,
      `App: ${navigator.userAgent}`,
    ].join("\n");
  };

  // Recovers from what it can by itself (lost connection, expired links, a
  // stalled or damaged stream, formats Chromium rejects) before showing an error.
  const episodeKey = `${activeSource ?? ""}:${currentEpisode}:${playbackMode}`;
  const { health, reset: resetRecovery } = usePlaybackHealth({
    videoRef,
    bridge: engineBridge,
    streamRevision,
    active: Boolean(playUrl),
    delivery,
    episodeKey,
    onReload: ({ freshLink, resumeAt, failure }) => {
      if (resumeAt != null) lastPlaybackTimeRef.current = resumeAt;
      const resumeFrom = resumeAt ?? lastPlaybackTimeRef.current;
      if (!freshLink) {
        // Same link: a new player at the same spot.
        resumeAfterLoadRef.current = resumeFrom;
        setStreamRevision((r) => r + 1);
        return;
      }
      void loadStream(String(currentEpisode), resumeFrom != null ? { resumeFrom } : undefined);
      setRecoveryNote(
        failure.kind === "expired" ? "Getting a fresh stream link…" : "Reconnecting to the stream…"
      );
    },
    onCompatible: ({ resumeAt }) => {
      if (resumeAt != null) lastPlaybackTimeRef.current = resumeAt;
      const resumeFrom = resumeAt ?? lastPlaybackTimeRef.current;
      compatibleKeysRef.current.add(episodeKey);
      void loadStream(String(currentEpisode), resumeFrom != null ? { resumeFrom } : undefined);
      setRecoveryNote("Switching to compatible playback…");
    },
    onGiveUp: (failure) => {
      const video = videoRef.current;
      if (video && video.currentTime > 0) lastPlaybackTimeRef.current = video.currentTime;
      const http = failure.httpStatus ? `, HTTP ${failure.httpStatus}` : "";
      const description = describePlaybackFailure(failure, sourceLabel);
      setPlaybackFailure({
        ...description,
        diagnostics: describeSituation(`${failure.kind} (${failure.code}${http})`),
      });
      setPlaybackError(description.title);
    },
    onLog: logPlaybackEvent,
  });

  useEffect(() => {
    if (!episode?.id) {
      anilistListRef.current = null;
      anilistSyncedEpisodeRef.current = null;
      return;
    }

    // Prefer a resolved AniList id from show details; never assume episode.id is AniList
    // (provider-native numeric ids — e.g. anidb.app — collide with AniList media ids).
    const fromEpisode = Number(episode.id);
    const mediaId =
      Number.isInteger(fromEpisode) && fromEpisode > 0 && episode.id !== episode.providerId
        ? fromEpisode
        : null;

    if (mediaId == null) {
      anilistListRef.current = null;
      return;
    }

    anilistListRef.current = { mediaId };

    let cancelled = false;
    void (async () => {
      try {
        const status = await window.anilist.getStatus();
        if (!status.connected || cancelled) return;
        const details = await window.anilist.getShowDetails(mediaId);
        if (cancelled) return;
        const listEntry = details.mediaListEntry;
        anilistListRef.current = {
          mediaId,
          listEntryId: listEntry?.id,
          currentStatus: listEntry?.status as AniListMediaListStatus | undefined,
          totalEpisodes: details.episodes ?? undefined,
        };
      } catch {
        anilistListRef.current = { mediaId };
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [episode?.id, episode?.providerId]);

  useEffect(() => {
    if (showLoading || !showDetails) return;
    const mediaId = showDetails.anilistMediaId;
    if (mediaId == null) return;

    const prev = anilistListRef.current;
    const next = {
      mediaId,
      listEntryId: showDetails.anilistListEntry?.id ?? prev?.listEntryId,
      currentStatus:
        (showDetails.anilistListEntry?.status as AniListMediaListStatus | undefined) ??
        prev?.currentStatus,
      totalEpisodes: prev?.totalEpisodes,
    };
    const subCount = showDetails.episodes.sub?.length ?? 0;
    const dubCount = showDetails.episodes.dub?.length ?? 0;
    const totalEpisodes = Math.max(subCount, dubCount);
    if (totalEpisodes > 0) {
      next.totalEpisodes = totalEpisodes;
    }
    anilistListRef.current = next;
  }, [showLoading, showDetails]);

  useEffect(() => {
    if (!episode) return;
    setCurrentEpisode(episode.index);
    playbackModeRef.current = episode.mode;
    setPlaybackMode(episode.mode);
  }, [episode?.id, episode?.providerId, episode?.index, episode?.mode]);

  useEffect(() => {
    if (!episode || disabledHistoryProvider) return;
    const resumeFrom = resumeFromMs != null && resumeFromMs > 0 ? resumeFromMs / 1000 : undefined;
    void loadStream(String(episode.index), resumeFrom != null ? { resumeFrom } : undefined);
  }, [
    disabledHistoryProvider,
    episode?.id,
    episode?.providerId,
    episode?.index,
    episode?.mode,
    loadStream,
    resumeFromMs,
  ]);

  useEffect(() => {
    if (showLoading || !episode || !playUrl) return;
    const pending = deferredHistoryUpsertRef.current;
    if (!pending || pending.revision !== streamRevision) return;

    const prev = lastHistoryEntryRef.current;
    const entry = buildWatchHistoryEntry(
      getSourceEpisode() ?? episode,
      pending.ep,
      historyProviderRef.current,
      showDetails,
      playbackModeRef.current
    );
    const video = videoRef.current;
    if (video && !Number.isNaN(video.currentTime) && video.currentTime > 0) {
      entry.currentDurationMs = Math.max(
        entry.currentDurationMs,
        Math.floor(video.currentTime * 1000)
      );
    }
    if (video && Number.isFinite(video.duration) && video.duration > 0) {
      entry.totalDurationMs = Math.floor(video.duration * 1000);
    } else if (prev && prev.id === entry.id && prev.totalDurationMs > 0) {
      entry.totalDurationMs = prev.totalDurationMs;
    }
    lastHistoryEntryRef.current = entry;
    deferredHistoryUpsertRef.current = null;
  }, [showLoading, showDetails, playUrl, episode, streamRevision, getSourceEpisode]);

  useEffect(() => {
    return () => {
      activeLoadTokenRef.current += 1;
      const transcodeUrl = activeTranscodeUrlRef.current;
      const transcodeVariant = activeTranscodeVariantRef.current;
      activeTranscodeUrlRef.current = null;
      activeTranscodeVariantRef.current = null;
      if (transcodeUrl) {
        void window.streamProvider.cancelTranscodedStream(transcodeUrl, transcodeVariant);
      }
    };
  }, []);

  const onEpisodeSelect = useCallback(
    (ep: string, mode?: Episode["mode"]) => {
      const nextMode = mode ?? playbackModeRef.current;
      if (Number(ep) === currentEpisode && nextMode === playbackModeRef.current) return;
      setCurrentEpisode(Number(ep));
      anilistSyncedEpisodeRef.current = null;
      void (async () => {
        await syncHistoryProgress();
        await loadStream(ep, { mode: nextMode });
      })();
    },
    [currentEpisode, loadStream, syncHistoryProgress]
  );

  const onSidebarSelect = useCallback(
    (index: number, mode: Episode["mode"]) => {
      onEpisodeSelect(String(index), mode);
    },
    [onEpisodeSelect]
  );

  /** Neighbouring episodes that exist in the current sub/dub mode. */
  const { prevEpisode, nextEpisode } = useMemo(() => {
    const available = sidebarEpisodes
      .filter((e) => (playbackMode === "dub" ? e.hasDub : e.hasSub))
      .map((e) => e.index);
    const prev = available.filter((i) => i < currentEpisode).pop() ?? null;
    const next = available.find((i) => i > currentEpisode) ?? null;
    return { prevEpisode: prev, nextEpisode: next };
  }, [sidebarEpisodes, playbackMode, currentEpisode]);

  const playNextEpisode = useCallback(() => {
    if (nextEpisode == null) return;
    onEpisodeSelect(String(nextEpisode));
  }, [nextEpisode, onEpisodeSelect]);

  const playPrevEpisode = useCallback(() => {
    if (prevEpisode == null) return;
    onEpisodeSelect(String(prevEpisode));
  }, [prevEpisode, onEpisodeSelect]);

  // Live-transcoded HLS can report an infinite duration at loadedmetadata. Take the
  // first finite value instead (only once, so a growing playlist doesn't refetch).
  useEffect(() => {
    const video = videoRef.current;
    if (!playUrl || !video) return;
    const onDurationChange = () => {
      const d = video.duration;
      if (!Number.isFinite(d) || d <= 0) return;
      setVideoDurationSec((current) => current ?? Math.round(d));
    };
    video.addEventListener("durationchange", onDurationChange);
    return () => {
      video.removeEventListener("durationchange", onDurationChange);
    };
  }, [playUrl, streamRevision]);

  const [skipSegments, setSkipSegments] = useState<SkipTimeSegment[]>([]);
  const skipMediaId = showDetails?.anilistMediaId ?? null;

  // Fetch intro/outro timestamps once the episode length is known: AniSkip uses it
  // to pick timestamps from the matching release. The AniList id comes from the
  // stream result (anilistListRef) or, failing that, from show details.
  useEffect(() => {
    setSkipSegments([]);
    if (!playUrl || videoDurationSec == null) return;
    const mediaId = anilistListRef.current?.mediaId ?? skipMediaId;
    if (mediaId == null) return;

    let cancelled = false;
    void window.skipTimes
      .get({
        anilistMediaId: mediaId,
        episode: currentEpisode,
        episodeLengthSec: videoDurationSec,
      })
      .then((segments) => {
        if (!cancelled) setSkipSegments(segments);
      })
      .catch(() => {
        // best-effort
      });
    return () => {
      cancelled = true;
    };
  }, [playUrl, currentEpisode, skipMediaId, videoDurationSec]);

  const mediaSessionTitle =
    showDetails?.title.english ??
    showDetails?.title.romaji ??
    episode?.title.english ??
    episode?.title.romanji ??
    "MUX";
  const mediaSessionArtwork =
    showDetails?.coverImage ?? showDetails?.bannerImage ?? episode?.thumbnail ?? null;

  // OS now-playing info and media keys (macOS Now Playing, Windows media overlay).
  useEffect(() => {
    if (!("mediaSession" in navigator) || !playUrl) return;
    const session = navigator.mediaSession;
    session.metadata = new MediaMetadata({
      title: `Episode ${currentEpisode}`,
      artist: mediaSessionTitle,
      album: playbackMode === "dub" ? "Dub" : "Sub",
      artwork: mediaSessionArtwork ? [{ src: mediaSessionArtwork, sizes: "512x512" }] : [],
    });
    session.setActionHandler("nexttrack", nextEpisode != null ? playNextEpisode : null);
    session.setActionHandler("previoustrack", prevEpisode != null ? playPrevEpisode : null);
    return () => {
      session.setActionHandler("nexttrack", null);
      session.setActionHandler("previoustrack", null);
    };
  }, [
    playUrl,
    currentEpisode,
    playbackMode,
    mediaSessionTitle,
    mediaSessionArtwork,
    nextEpisode,
    prevEpisode,
    playNextEpisode,
    playPrevEpisode,
  ]);

  useEffect(() => {
    return () => {
      if ("mediaSession" in navigator) navigator.mediaSession.metadata = null;
    };
  }, []);

  const [playerPrefs] = usePlayerPreferences();

  // Watched threshold: once playback passes it (85% by default), the episode counts
  // as watched: history is saved and AniList progress moves on. Done once per episode.
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !playUrl) return;
    const key = `${episode?.id ?? ""}:${currentEpisode}`;
    const ratio = watchedRatio(playerPrefs);
    const onTimeUpdate = () => {
      if (watchedMarkedRef.current === key) return;
      const duration = video.duration;
      if (!Number.isFinite(duration) || duration <= 0) return;
      if (video.currentTime / duration < ratio) return;
      watchedMarkedRef.current = key;
      void syncHistoryProgress();
      void syncAniListProgress(currentEpisode, true);
      // Lets auto-delete clear the downloaded copy of this episode.
      void window.download.markWatched({
        showId: episode?.id ? String(episode.id) : null,
        showTitle: displayNameRef.current,
        episodeIndex: currentEpisode,
      });
    };
    video.addEventListener("timeupdate", onTimeUpdate);
    return () => video.removeEventListener("timeupdate", onTimeUpdate);
  }, [
    playUrl,
    streamRevision,
    currentEpisode,
    episode?.id,
    playerPrefs,
    syncHistoryProgress,
    syncAniListProgress,
  ]);
  const enabledSources = useMemo(() => getEnabledStreamProviders(), []);
  const sourceOptions = useMemo(
    () => enabledSources.map((id) => ({ id, label: STREAM_PROVIDER_LABELS[id] })),
    [enabledSources]
  );

  // A new episode gets a fresh chance on every source.
  useEffect(() => {
    setFailedSources([]);
  }, [currentEpisode, playbackMode]);

  const nextSource = useMemo(
    () => enabledSources.find((p) => p !== activeSource && !failedSources.includes(p)) ?? null,
    [enabledSources, activeSource, failedSources]
  );

  /** Re-plays the current episode from another source, keeping the position. */
  const switchSource = useCallback(
    async (provider: StreamProviderName): Promise<void> => {
      if (!episode || sourceSwitching) return;
      const video = videoRef.current;
      const resumeFrom =
        video && Number.isFinite(video.currentTime) && video.currentTime > 1
          ? video.currentTime
          : (lastPlaybackTimeRef.current ?? undefined);

      setSourceSwitching(true);
      try {
        if (provider === originalProviderRef.current) {
          sourceOverrideRef.current = null;
        } else {
          const titles = [
            showDetails?.title.english,
            showDetails?.title.romaji,
            episode.title.english,
            episode.title.romanji,
            showDetails?.title.native,
          ].filter((t, i, all): t is string => Boolean(t) && all.indexOf(t) === i);
          const match = await window.streamProvider.resolveShow(provider, {
            anilistMediaId: anilistListRef.current?.mediaId ?? showDetails?.anilistMediaId ?? null,
            titles,
          });
          if (!match) {
            setFailedSources((prev) => (prev.includes(provider) ? prev : [...prev, provider]));
            setError(`This show isn't available on ${STREAM_PROVIDER_LABELS[provider]}.`);
            setPlayUrl("");
            return;
          }
          sourceOverrideRef.current = { provider, id: match.id, providerId: match.providerId };
        }
        resetRecovery();
        setRecoveryNote(null);
        await loadStream(String(currentEpisode), resumeFrom ? { resumeFrom } : undefined);
      } finally {
        setSourceSwitching(false);
      }
    },
    [episode, sourceSwitching, showDetails, resetRecovery, loadStream, currentEpisode]
  );

  const tryNextSource = useCallback(() => {
    if (activeSource) {
      setFailedSources((prev) => (prev.includes(activeSource) ? prev : [...prev, activeSource]));
    }
    if (nextSource) void switchSource(nextSource);
  }, [activeSource, nextSource, switchSource]);

  const onQualitySelect = useCallback(
    (qualityId: string) => {
      const stream = activeStreamRef.current;
      if (!stream || !qualityId || qualityId === selectedQuality) return;

      void (async () => {
        activeLoadTokenRef.current += 1;
        const loadToken = activeLoadTokenRef.current;
        const resumeFrom = videoRef.current?.currentTime;
        if (resumeFrom != null && resumeFrom > 0) {
          resumeAfterLoadRef.current = resumeFrom;
        }

        const previousUrl = activeTranscodeUrlRef.current;
        const previousVariant = activeTranscodeVariantRef.current;
        if (previousUrl) {
          activeTranscodeUrlRef.current = null;
          activeTranscodeVariantRef.current = null;
          void window.streamProvider.cancelTranscodedStream(previousUrl, previousVariant);
        }

        setSelectedQuality(qualityId);
        setLoadingEpisode(true);
        setPlaybackError(null);
        setPlaybackFailure(null);
        setError(null);
        setPlayUrl("");

        try {
          const { url, referer } = stream;
          const base = await window.streamProvider.getStreamProxyBaseUrl();
          // Same delivery as before: an episode that needed ffmpeg still does.
          const shouldTranscode = deliveryRef.current === "compatible";
          if (shouldTranscode) {
            activeTranscodeUrlRef.current = url;
            activeTranscodeVariantRef.current = qualityId;
            setTranscodeProgress({
              active: true,
              progressPercent: 0,
              message: "Switching quality...",
            });
            await window.streamProvider.prepareTranscodedStream(url, referer, qualityId);
            if (activeLoadTokenRef.current !== loadToken) return;
            setTranscodeProgress({
              active: false,
              progressPercent: 100,
              message: "Ready to play",
            });
          }

          const variantQuery = `&variant=${encodeURIComponent(qualityId)}`;
          const urlWithProxy = shouldTranscode
            ? `${base}/transcode/playlist.m3u8?url=${encodeURIComponent(url)}&referer=${encodeURIComponent(referer)}${variantQuery}`
            : `${base}/stream/playlist.m3u8?url=${encodeURIComponent(url)}&referer=${encodeURIComponent(referer)}${variantQuery}`;
          if (activeLoadTokenRef.current !== loadToken) return;
          setPlayUrl(urlWithProxy);
          setStreamRevision((r) => r + 1);
        } catch (err) {
          if (activeLoadTokenRef.current !== loadToken) return;
          setError(err instanceof Error ? ipcErrorText(err.message) : "Failed to switch quality");
        } finally {
          if (activeLoadTokenRef.current === loadToken) {
            setLoadingEpisode(false);
            setTranscodeProgress(null);
          }
        }
      })();
    },
    [selectedQuality]
  );

  const retryStream = useCallback(() => {
    if (!Number.isFinite(currentEpisode)) return;
    resetRecovery();
    const el = videoRef.current;
    const fromVideo =
      el && !Number.isNaN(el.currentTime) && el.currentTime > 0 ? el.currentTime : null;
    const resumeFrom = fromVideo ?? lastPlaybackTimeRef.current ?? undefined;
    setPlayUrl("");
    setPlaybackError(null);
    setPlaybackFailure(null);
    setRecoveryNote(null);
    setError(null);
    void loadStream(currentEpisode.toString(), resumeFrom != null ? { resumeFrom } : undefined);
  }, [resetRecovery, currentEpisode, loadStream]);

  /** Episode loads already retried once on the same source (source:episode:mode). */
  const silentRetriesRef = useRef(new Set<string>());
  const [sourceNotice, setSourceNotice] = useState<string | null>(null);
  useEffect(() => {
    if (!sourceNotice) return;
    const id = window.setTimeout(() => setSourceNotice(null), 4000);
    return () => window.clearTimeout(id);
  }, [sourceNotice]);

  // When the current source can't load: first retry it once quietly (most
  // failures are passing ones, such as a provider rotating its keys), then
  // move on to the next untried source (once per source per episode).
  useEffect(() => {
    if (sourceSwitching || loadingEpisode) return;
    if (!error && !playbackError) return;
    const retryKey = `${activeSource ?? ""}:${currentEpisode}:${playbackMode}`;
    if (error && !silentRetriesRef.current.has(retryKey)) {
      silentRetriesRef.current.add(retryKey);
      retryStream();
      return;
    }
    if (!playerPrefs.autoSwitchSource || !nextSource) return;
    const from = activeSource ? STREAM_PROVIDER_LABELS[activeSource] : null;
    setSourceNotice(
      from
        ? `${from} isn't working right now. Switched to ${STREAM_PROVIDER_LABELS[nextSource]}.`
        : `Switched to ${STREAM_PROVIDER_LABELS[nextSource]}.`
    );
    tryNextSource();
  }, [
    error,
    playbackError,
    playerPrefs.autoSwitchSource,
    sourceSwitching,
    loadingEpisode,
    nextSource,
    tryNextSource,
    retryStream,
    activeSource,
    currentEpisode,
    playbackMode,
  ]);

  useEffect(() => {
    return () => {
      void syncHistoryProgress({ sync: true });
    };
  }, [syncHistoryProgress]);

  useEffect(() => {
    const flushSyncOnExit = () => {
      void syncHistoryProgress({ sync: true });
    };
    const flushAsyncOnHidden = () => {
      void syncHistoryProgress();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        flushAsyncOnHidden();
      }
    };
    window.addEventListener("beforeunload", flushSyncOnExit);
    window.addEventListener("pagehide", flushSyncOnExit);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.removeEventListener("beforeunload", flushSyncOnExit);
      window.removeEventListener("pagehide", flushSyncOnExit);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [syncHistoryProgress]);

  const displayName =
    showDetails?.title.english ??
    showDetails?.title.romaji ??
    showDetails?.title.native ??
    episode?.title.english ??
    episode?.title.romanji ??
    episode?.title.native ??
    "Unknown";
  displayNameRef.current = displayName;

  useEffect(() => {
    let cancelled = false;
    const syncDownloads = async () => {
      try {
        const items = await window.download.getDownloads();
        if (!cancelled) {
          const found = items.find(
            (d) =>
              d.showTitle === displayName &&
              d.episodeIndex === currentEpisode &&
              d.mode === playbackMode
          );
          setDownloadItem(found || null);
        }
      } catch {
        // ignore
      }
    };
    void syncDownloads();
    const unsubscribe = window.download.onProgress((item) => {
      if (
        item.showTitle === displayName &&
        item.episodeIndex === currentEpisode &&
        item.mode === playbackMode
      ) {
        setDownloadItem(item);
      }
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [displayName, currentEpisode, playbackMode]);

  const handleDownload = useCallback(async () => {
    const stream = activeStreamRef.current;
    if (!stream || !playUrl) return;
    const qualityObj = streamQualities.find((q) => q.id === selectedQuality);
    const thumb = episode?.thumbnail ?? showDetails?.coverImage ?? showDetails?.bannerImage ?? null;

    await window.download.startDownload({
      showId: episode?.id ? String(episode.id) : undefined,
      anilistId: anilistListRef.current?.mediaId,
      history: lastHistoryEntryRef.current
        ? {
            provider: lastHistoryEntryRef.current.provider,
            episode: lastHistoryEntryRef.current.episode,
          }
        : undefined,
      showTitle: displayName,
      episodeIndex: currentEpisode,
      mode: playbackMode,
      url: stream.url,
      referer: stream.referer,
      qualityVariant: selectedQuality,
      qualityLabel: qualityObj?.label,
      thumbnail: thumb,
    });
  }, [
    playUrl,
    streamQualities,
    selectedQuality,
    episode?.thumbnail,
    showDetails?.coverImage,
    showDetails?.bannerImage,
    displayName,
    currentEpisode,
    playbackMode,
  ]);

  /** The next quality down from the current one, for "Lower quality" on a slow source. */
  const lowerQualityId = useMemo(() => {
    if (streamQualities.length < 2) return null;
    const current = streamQualities.find((q) => q.id === selectedQuality) ?? streamQualities[0];
    if (current?.height) {
      const currentHeight = current.height;
      const lower = streamQualities
        .filter((q) => q.height != null && q.height < currentHeight)
        .sort((a, b) => (b.height ?? 0) - (a.height ?? 0))[0];
      return lower?.id ?? null;
    }
    const index = streamQualities.findIndex((q) => q.id === current?.id);
    return streamQualities[index + 1]?.id ?? null;
  }, [streamQualities, selectedQuality]);

  const streamErrorInfo: FailureReport | null = error
    ? {
        ...describeStreamLookupError(error, sourceLabel, navigator.onLine),
        diagnostics: describeSituation(`stream lookup failed: ${error}`),
      }
    : null;

  if (!episode) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-4 p-8 min-h-0">
        <p className="text-muted-foreground">
          No episode selected. Go back and pick an episode to play.
        </p>
        <Button type="button" variant="outline" onClick={goBack}>
          Go back
        </Button>
      </div>
    );
  }

  if (disabledHistoryProvider) {
    return (
      <>
        <div className="flex flex-1 flex-col items-center justify-center gap-4 p-8 min-h-0">
          <p className="text-muted-foreground">This watch history entry can&apos;t be resumed.</p>
          <Button type="button" variant="outline" onClick={goBack}>
            Go back
          </Button>
        </div>
        <DisabledStreamProviderDialog
          provider={disabledHistoryProvider}
          open
          onOpenChange={(open) => {
            if (!open) {
              goBack();
            }
          }}
        />
      </>
    );
  }

  // Watch party: same key on every copy for this show, episode and sub/dub.
  const partyEpisode: PartyEpisode | null = episode
    ? {
        key: `${episode.id}:${currentEpisode}:${playbackMode}`,
        label: `${displayName}, Episode ${currentEpisode}`,
        state: {
          episode: { ...episode, index: currentEpisode, mode: playbackMode },
          providerOverride: streamProviderOverride,
        },
      }
    : null;

  return (
    <div className="flex h-full min-h-0 w-full flex-1 flex-col lg:flex-row">
      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
        {sourceNotice ? (
          <div
            role="status"
            className="pointer-events-none absolute left-1/2 top-16 z-40 -translate-x-1/2 rounded-full border border-white/15 bg-black/80 px-4 py-1.5 text-sm text-white shadow-lg backdrop-blur"
          >
            {sourceNotice}
          </div>
        ) : null}
        <WatchVideoPlayerShell
          playUrl={playUrl}
          streamRevision={streamRevision}
          loadingEpisode={loadingEpisode}
          transcodeProgress={transcodeProgress}
          streamError={error}
          playbackError={playbackError}
          displayName={displayName}
          partyEpisode={partyEpisode}
          isDub={playbackMode === "dub"}
          showLoading={showLoading}
          hasShowDetails={Boolean(showDetails)}
          showError={showError}
          currentEpisode={currentEpisode}
          videoRef={videoRef}
          showKey={episode?.id ?? null}
          subtitleTracks={subtitleTracks}
          streamQualities={streamQualities}
          selectedQuality={selectedQuality}
          onBack={goBack}
          onDownload={() => {
            void handleDownload();
          }}
          isDownloading={
            downloadItem?.status === "downloading" || downloadItem?.status === "queued"
          }
          isDownloaded={downloadItem?.status === "completed"}
          onQualitySelect={onQualitySelect}
          skipSegments={skipSegments}
          nextEpisode={nextEpisode}
          onPlayNextEpisode={playNextEpisode}
          sources={sourceOptions}
          activeSourceId={activeSource}
          sourceSwitching={sourceSwitching}
          onSourceSelect={(id) => {
            if (id !== activeSource) void switchSource(id as StreamProviderName);
          }}
          nextSourceLabel={nextSource ? STREAM_PROVIDER_LABELS[nextSource] : null}
          onTryNextSource={tryNextSource}
          onRetryStream={retryStream}
          health={health}
          playbackFailure={playbackFailure}
          streamErrorInfo={streamErrorInfo}
          recoveryNote={recoveryNote}
          onLowerQuality={lowerQualityId ? () => onQualitySelect(lowerQualityId) : null}
          engineBridge={engineBridge}
          onLoadedMetadata={handleVideoLoadedMetadata}
          onPause={handleVideoPause}
          onEnded={handleVideoEnded}
          onPlaying={handleVideoPlaying}
        />
      </div>
      <WatchEpisodeSidebar
        episodes={sidebarEpisodes}
        currentEpisode={currentEpisode}
        currentMode={playbackMode}
        loading={showLoading}
        selecting={loadingEpisode}
        onSelectEpisode={onSidebarSelect}
      />
    </div>
  );
}
