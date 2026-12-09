import { ArrowLeft, Loader2, SkipForward } from "lucide-react";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";

import { Anime4KLayer } from "@/renderer/components/player/anime4k-layer";
import { useHotkeyBadge } from "@/renderer/components/player/hotkey-badge";
import { UpscalerButton } from "@/renderer/components/player/upscaler-button";
import { VideoJsReactPlayer } from "@/renderer/components/player/videojs-react-player";
import { Button } from "@/renderer/components/ui/button";
import { usePlayerHotkeys } from "@/renderer/hooks/use-player-hotkeys";
import { type Anime4KInfo, isAnime4KSupported } from "@/renderer/lib/anime4k";
import { linkOlderDownload } from "@/renderer/lib/link-older-download";
import { readOfflineProgress, saveOfflineProgress } from "@/renderer/lib/offline-progress";
import { usePlayerPreferences, watchedRatio } from "@/renderer/lib/player-preferences";
import { readShowPlaybackPrefs, updateShowPlaybackPrefs } from "@/renderer/lib/show-playback-prefs";
import { downloadDisplayTitle, useTitleLanguage } from "@/renderer/lib/title-preferences";
import type { DownloadItem } from "@/shared/download-types";
import type { AniListMediaListStatus, HistoryEntry } from "@/shared/types";

/** Continue Watching entry for a download (same id format as the online player). */
async function upsertOfflineHistory(item: DownloadItem, video: HTMLVideoElement): Promise<void> {
  const ref = item.history;
  if (!ref || !Number.isFinite(video.duration) || video.duration <= 0) return;
  if (await window.privacy.getIncognito()) return;
  const entry: HistoryEntry = {
    id: `${ref.provider}:${ref.episode.id || ref.episode.providerId}-${ref.episode.index}`,
    provider: ref.provider as HistoryEntry["provider"],
    episode: ref.episode,
    currentDurationMs: Math.floor(video.currentTime * 1000),
    totalDurationMs: Math.floor(video.duration * 1000),
    timestamp: Date.now(),
  };
  await window.recentlyWatched.upsert(entry).catch(() => undefined);
}

/** AniList and MyAnimeList progress once a downloaded episode counts as watched. */
async function syncOfflineProgress(item: DownloadItem): Promise<void> {
  const mediaId = item.anilistId;
  if (!mediaId || (await window.privacy.getIncognito())) return;
  let totalEpisodes: number | undefined;
  try {
    const status = await window.anilist.getStatus();
    if (status.connected) {
      const details = await window.anilist.getShowDetails(mediaId);
      totalEpisodes = details.episodes ?? undefined;
      await window.anilist.syncWatchProgress({
        mediaId,
        episodeNumber: item.episodeIndex,
        totalEpisodes,
        currentStatus: details.mediaListEntry?.status as AniListMediaListStatus | undefined,
        listEntryId: details.mediaListEntry?.id,
        episodeCompleted: true,
      });
    }
  } catch {
    // best-effort
  }
  void window.mal
    .syncProgress({
      anilistId: mediaId,
      episodeNumber: item.episodeIndex,
      totalEpisodes: totalEpisodes ?? null,
      episodeCompleted: true,
    })
    .catch(() => undefined);
}

/**
 * Offline player: plays a downloaded episode in MUX's player (mux-media://),
 * resumes where it left off and offers the next downloaded episode.
 */
export function PlayerPage() {
  const titleLanguage = useTitleLanguage();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const downloadId = params.get("download") ?? "";
  const [downloads, setDownloads] = useState<DownloadItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [prefs, updatePrefs] = usePlayerPreferences();
  const videoRef = useRef<HTMLVideoElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [upscalerOpen, setUpscalerOpen] = useState(false);
  const [upscaleInfo, setUpscaleInfo] = useState<Anime4KInfo | null>(null);
  const [upscaleError, setUpscaleError] = useState(false);
  const markedRef = useRef(false);
  const hotkeyBadge = useHotkeyBadge();
  usePlayerHotkeys(videoRef, true, hotkeyBadge.show);

  useEffect(() => {
    void window.download.getDownloads().then((items) => {
      setDownloads(items.filter((d) => d.status === "completed"));
    });
  }, []);

  const item = downloads?.find((d) => d.id === downloadId) ?? null;

  // Older downloads (before 1.1.2) don't know their show: match it once, online.
  useEffect(() => {
    if (!item || (item.anilistId && item.history)) return;
    let cancelled = false;
    void linkOlderDownload(item).then((linked) => {
      if (!linked || cancelled) return;
      setDownloads((list) =>
        list
          ? list.map((d) =>
              d.showTitle === item.showTitle
                ? {
                    ...d,
                    anilistId: d.anilistId ?? linked.anilistId,
                    showId: d.showId ?? linked.showId,
                    history:
                      d.history ??
                      (linked.history
                        ? {
                            ...linked.history,
                            episode: {
                              ...linked.history.episode,
                              index: d.episodeIndex,
                              mode: d.mode,
                            },
                          }
                        : undefined),
                  }
                : d
            )
          : list
      );
    });
    return () => {
      cancelled = true;
    };
    // Once per download opened.
  }, [item?.id]);
  const next = useMemo(() => {
    if (!item || !downloads) return null;
    const siblings = downloads
      .filter((d) => d.showTitle === item.showTitle && d.episodeIndex > item.episodeIndex)
      .sort(
        (a, b) =>
          a.episodeIndex - b.episodeIndex ||
          Number(b.mode === item.mode) - Number(a.mode === item.mode)
      );
    return siblings[0] ?? null;
  }, [item, downloads]);

  const showKey = item ? (item.showId ?? `title:${item.showTitle.toLowerCase()}`) : null;

  useEffect(() => {
    markedRef.current = false;
    setError(null);
  }, [downloadId]);

  // Resume, remembered speed/volume, saved position and the watched mark.
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !item) return;
    const ratio = watchedRatio(prefs);
    let lastSaved = 0;
    const onLoaded = () => {
      const saved = readOfflineProgress()[item.id];
      if (saved && saved.t > 5 && saved.t / saved.d < 0.95) video.currentTime = saved.t;
      const show = readShowPlaybackPrefs(showKey);
      if (show.speed != null) video.playbackRate = show.speed;
      if (show.volume != null) video.volume = show.volume;
    };
    const save = () => {
      saveOfflineProgress(item.id, video.currentTime, video.duration);
      void upsertOfflineHistory(item, video);
    };
    const onTime = () => {
      const now = Date.now();
      if (now - lastSaved > 5000) {
        lastSaved = now;
        save();
      }
      if (!markedRef.current && video.duration > 0 && video.currentTime / video.duration >= ratio) {
        markedRef.current = true;
        save();
        void syncOfflineProgress(item);
        void window.download.markWatched({
          showId: item.showId ?? null,
          showTitle: item.showTitle,
          episodeIndex: item.episodeIndex,
        });
      }
    };
    const onRate = () => updateShowPlaybackPrefs(showKey, { speed: video.playbackRate });
    const onVolume = () => updateShowPlaybackPrefs(showKey, { volume: video.volume });
    video.addEventListener("loadedmetadata", onLoaded);
    video.addEventListener("timeupdate", onTime);
    video.addEventListener("pause", save);
    video.addEventListener("ratechange", onRate);
    video.addEventListener("volumechange", onVolume);
    if (video.readyState >= 1) onLoaded();
    return () => {
      save();
      video.removeEventListener("loadedmetadata", onLoaded);
      video.removeEventListener("timeupdate", onTime);
      video.removeEventListener("pause", save);
      video.removeEventListener("ratechange", onRate);
      video.removeEventListener("volumechange", onVolume);
    };
  }, [item, prefs, showKey]);

  const playNext = useCallback(() => {
    if (next) void navigate(`/player?download=${encodeURIComponent(next.id)}`, { replace: true });
  }, [navigate, next]);

  const onEnded = useCallback(() => {
    if (next && prefs.autoplayNext) playNext();
  }, [next, prefs.autoplayNext, playNext]);

  return (
    <div className="fixed inset-0 top-12 z-50 flex flex-col bg-black">
      <div className="flex shrink-0 items-center gap-2 bg-black/80 p-2">
        <Button
          variant="ghost"
          size="icon"
          className="text-white hover:bg-white/20 hover:text-white"
          aria-label="Back to downloads"
          onClick={() => void navigate("/downloads")}
        >
          <ArrowLeft className="h-5 w-5" />
        </Button>
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium text-white">
            {item
              ? `${downloadDisplayTitle(item, titleLanguage)} · Episode ${item.episodeIndex}`
              : "Downloaded episode"}
          </p>
          <p className="text-xs text-white/50">Offline · from your downloads</p>
        </div>
        {item && !error && isAnime4KSupported() ? (
          <UpscalerButton
            open={upscalerOpen}
            onOpenChange={setUpscalerOpen}
            info={upscaleInfo}
            error={upscaleError}
            onModeChange={() => setUpscaleError(false)}
          />
        ) : null}
        {next ? (
          <Button
            variant="ghost"
            size="sm"
            className="gap-1.5 text-white hover:bg-white/20 hover:text-white"
            onClick={playNext}
          >
            <SkipForward className="h-4 w-4" />
            Episode {next.episodeIndex}
          </Button>
        ) : null}
      </div>
      <div ref={stageRef} className="relative min-h-0 flex-1">
        {downloads === null ? (
          <div className="flex h-full items-center justify-center text-white/60">
            <Loader2 className="h-8 w-8 animate-spin" />
          </div>
        ) : !item ? (
          <p className="flex h-full items-center justify-center text-white/70">
            This download isn&apos;t in your library any more.
          </p>
        ) : error ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-white/80">
            <p>{error}</p>
            <Button
              variant="outline"
              onClick={() => void window.download.openDownloadFile(item.savePath)}
            >
              Open in system player
            </Button>
          </div>
        ) : (
          <VideoJsReactPlayer
            key={item.id}
            videoRef={videoRef}
            src={`mux-media://download/${encodeURIComponent(item.id)}`}
            className="absolute inset-0 h-full w-full bg-black object-contain"
            onEnded={onEnded}
            onError={() =>
              setError("This file can't be played here (it may be moved, deleted or damaged).")
            }
          />
        )}
        {item && !error ? (
          <Anime4KLayer
            shellRef={stageRef}
            videoRef={videoRef}
            mode={prefs.anime4k}
            sourceKey={item.id}
            onUnavailable={() => {
              setUpscaleError(true);
              updatePrefs({ anime4k: "off" });
            }}
            onInfo={setUpscaleInfo}
          />
        ) : null}
        {hotkeyBadge.badge}
      </div>
    </div>
  );
}
