import {
  ArrowLeft,
  Bell,
  BellRing,
  CheckSquare,
  Download,
  Loader2,
  Play,
  Search,
  X,
} from "lucide-react";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";

import { AniListListControls } from "@/renderer/components/anilist-list-controls";
import {
  DownloadOptionsDialog,
  type QualityChoice,
  pickQuality,
} from "@/renderer/components/download-options-dialog";
import { EpisodeCard } from "@/renderer/components/episode-card";
import { FallbackImage } from "@/renderer/components/fallback-image";
import { Button } from "@/renderer/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/renderer/components/ui/dialog";
import { Input } from "@/renderer/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/renderer/components/ui/select";
import { Skeleton } from "@/renderer/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/renderer/components/ui/tabs";
import { useGoBack } from "@/renderer/hooks/use-go-back";
import { useNotifications } from "@/renderer/hooks/use-notifications";
import { useShowDetails } from "@/renderer/hooks/use-show-details";
import {
  anilistCoverUrl,
  anilistMediaTitle,
  resolveProviderForAniListMedia,
  showPathForResolved,
  stripAniListDescription,
} from "@/renderer/lib/anilist-helpers";
import { queueDownloads } from "@/renderer/lib/download-queue";
import { watchedRatio } from "@/renderer/lib/player-preferences";
import { useTitleLanguage } from "@/renderer/lib/title-preferences";
import { cn } from "@/renderer/lib/utils";
import { isStreamProviderEnabled, isStreamProviderName } from "@/shared/stream-providers";
import type {
  AniListMediaListStatus,
  AniListRelatedMedia,
  HistoryEntry,
  Show,
} from "@/shared/types";
import { pickTitle } from "@/shared/utils/title";

const SHOW_DETAILS_EPISODE_SKELETON_COUNT = 8;

function ShowDetailsSkeleton({ onBack }: { onBack: () => void }) {
  return (
    <div
      className="relative mx-auto flex w-full max-w-[1600px] flex-col gap-0 p-6 md:p-8"
      aria-busy="true"
      aria-label="Loading show details"
    >
      <div className="relative -mx-8 overflow-hidden -mt-8">
        <div className="absolute inset-0 bg-muted" aria-hidden />
        <div className="relative z-10 flex flex-col gap-6 p-6 md:p-8">
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={onBack}
              className="text-foreground hover:bg-foreground/10"
              aria-label="Back"
            >
              <ArrowLeft className="h-5 w-5" />
            </Button>
            <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
              Back
            </span>
          </div>

          <div className="flex flex-col gap-6 md:flex-row md:items-start md:justify-between">
            <div className="max-w-3xl space-y-4">
              <Skeleton className="h-10 w-4/5 max-w-xl bg-foreground/10 md:h-14" />
              <div className="space-y-2">
                <Skeleton className="h-4 w-full max-w-2xl bg-foreground/10" />
                <Skeleton className="h-4 w-full max-w-2xl bg-foreground/10" />
                <Skeleton className="h-4 max-w-lg w-3/4 bg-foreground/10" />
              </div>
              <div className="flex flex-wrap gap-2">
                <Skeleton className="h-5 w-14 rounded-full bg-foreground/10" />
                <Skeleton className="h-5 w-20 rounded-full bg-foreground/10" />
                <Skeleton className="h-5 w-16 rounded-full bg-foreground/10" />
              </div>
              <Skeleton className="h-10 w-52 rounded-md bg-foreground/10" />
            </div>
            <Skeleton className="h-64 w-48 shrink-0 rounded-xl bg-foreground/10" />
          </div>
        </div>
      </div>

      <section className="pt-6 text-foreground md:pt-8">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <Skeleton className="h-10 w-full rounded-md md:max-w-md" />
          <div className="flex w-full gap-2 md:w-auto">
            <Skeleton className="h-10 flex-1 rounded-md md:w-[120px]" />
            <Skeleton className="h-10 w-[130px] rounded-md" />
          </div>
        </div>
        <ul className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: SHOW_DETAILS_EPISODE_SKELETON_COUNT }, (_, i) => (
            <li key={i} className="w-full">
              <Skeleton className="h-40 w-full rounded-2xl" />
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

interface LocationState {
  anime?: Show;
}

type AnimeMode = "sub" | "dub";
type EpisodeSort = "newest" | "oldest";

const MODES: AnimeMode[] = ["sub", "dub"];

export function ShowDetailsPage() {
  const { id } = useParams<{ id: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const goBack = useGoBack();
  const state = location.state as LocationState | null;

  const [playingEpisode, setPlayingEpisode] = useState<string | null>(null);
  const [activeMode, setActiveMode] = useState<AnimeMode>(state?.anime?.mode ?? "sub");
  const [episodeQuery, setEpisodeQuery] = useState("");
  const [episodeSort, setEpisodeSort] = useState<EpisodeSort>("newest");
  /** Multi-select mode for downloading several episodes at once. */
  const [selectMode, setSelectMode] = useState(false);
  /** Selected episode keys, `${mode}-${episode}`, so sub and dub selections stay apart. */
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(() => new Set());
  /** Last clicked card, for Shift+click range selection. */
  const lastSelectedRef = useRef<string | null>(null);

  useEffect(() => {
    if (!selectMode) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setSelectMode(false);
        setSelectedKeys(new Set());
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [selectMode]);
  const [downloadMap, setDownloadMap] = useState<
    Record<string, "downloading" | "completed" | "error">
  >({});
  /** Local watch history, for progress bars on episode cards. */
  const [historyEntries, setHistoryEntries] = useState<HistoryEntry[]>([]);
  const [openingSeasonId, setOpeningSeasonId] = useState<number | null>(null);
  /** URL search string whose episode popup was dismissed, so it doesn't reopen. */
  const [dismissedPrompt, setDismissedPrompt] = useState<string | null>(null);
  const { isFollowing } = useNotifications();
  const [followBusy, setFollowBusy] = useState(false);
  const [seasonError, setSeasonError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void window.recentlyWatched
      .read()
      .then((entries) => {
        if (!cancelled) setHistoryEntries(entries);
      })
      .catch(() => {
        // progress bars are optional
      });
    return () => {
      cancelled = true;
    };
  }, [id]);
  const searchParams = new URLSearchParams(location.search);
  const providerIdFromQuery = searchParams.get("providerId") ?? undefined;
  /** Non-default source this show was found on (see resolveProviderForAniListMedia). */
  const providerParam = searchParams.get("provider");
  const providerFromQuery =
    providerParam && isStreamProviderName(providerParam) && isStreamProviderEnabled(providerParam)
      ? providerParam
      : undefined;
  /** Episode the user clicked to get here (New episodes, Airing today): offered in a popup. */
  const intendedEpisode = searchParams.get("ep");
  const intendedMode: AnimeMode | undefined =
    searchParams.get("mode") === "dub"
      ? "dub"
      : searchParams.get("mode") === "sub"
        ? "sub"
        : undefined;

  const anime =
    state?.anime ??
    (id && providerIdFromQuery
      ? {
          id,
          providerId: providerIdFromQuery,
          name: "",
          episodeCount: 0,
          mode: intendedMode ?? ("sub" as const),
        }
      : null);

  useEffect(() => {
    setActiveMode(anime?.mode ?? "sub");
  }, [anime?.id, anime?.mode]);

  const { details, episodesByMode, loading, error } = useShowDetails(
    id,
    anime?.providerId,
    providerFromQuery
  );

  const anilistMediaId = details?.anilistMediaId ?? null;
  const hasAniListId = anilistMediaId != null && anilistMediaId > 0;

  useEffect(() => {
    const nextSubEpisodes =
      episodesByMode.sub.status === "loaded" ? episodesByMode.sub.episodes : [];
    const nextDubEpisodes =
      episodesByMode.dub.status === "loaded" ? episodesByMode.dub.episodes : [];
    const preferredMode = anime?.mode ?? "sub";
    const preferredEpisodes = preferredMode === "sub" ? nextSubEpisodes : nextDubEpisodes;
    const fallbackEpisodes = preferredMode === "sub" ? nextDubEpisodes : nextSubEpisodes;

    if (preferredEpisodes.length === 0 && fallbackEpisodes.length > 0) {
      setActiveMode(preferredMode === "sub" ? "dub" : "sub");
    }
  }, [anime?.mode, episodesByMode.dub, episodesByMode.sub]);

  const playEpisode = useCallback(
    (episode: string, mode?: AnimeMode) => {
      setPlayingEpisode(episode);

      void navigate("/watch", {
        state: {
          episode: {
            id: details?.id || id,
            providerId: details?.providerId || anime?.providerId,
            title: {
              english: details?.title.english,
              romanji: details?.title.romaji,
              native: details?.title.native,
            },
            thumbnail: details?.coverImage,
            index: Number(episode),
            mode: mode ?? activeMode,
          },
          providerOverride: providerFromQuery,
        },
      });
      setPlayingEpisode(null);
    },
    [
      navigate,
      details?.id,
      details?.providerId,
      details?.title.english,
      details?.title.romaji,
      details?.title.native,
      details?.coverImage,
      activeMode,
      id,
      anime?.providerId,
      providerFromQuery,
    ]
  );

  const titleLanguage = useTitleLanguage();
  const displayName = pickTitle(details?.title, titleLanguage, anime?.name ?? "Unknown");
  /** Stable (English-first) title used as the key for downloads, whatever the display language. */
  const storageName = pickTitle(details?.title, "english", anime?.name ?? "Unknown");
  const subEpisodes = episodesByMode.sub.status === "loaded" ? episodesByMode.sub.episodes : [];
  const dubEpisodes = episodesByMode.dub.status === "loaded" ? episodesByMode.dub.episodes : [];
  const hasSub = subEpisodes.length > 0;
  const hasDub = dubEpisodes.length > 0;
  const tabs = MODES.filter((mode) => (mode === "sub" ? hasSub : hasDub));
  const episodes = activeMode === "sub" ? subEpisodes : dubEpisodes;
  const richEpisodes =
    activeMode === "sub" ? (details?.episodes.sub ?? []) : (details?.episodes.dub ?? []);
  const episodeCards = episodes.map((episode, position) => {
    const richEpisode = richEpisodes[position];
    const parsedIndex = Number(episode);
    const index = Number.isFinite(parsedIndex) ? parsedIndex : position + 1;
    return {
      episode,
      index,
      title: richEpisode?.title ?? null,
      thumbnail: richEpisode?.thumbnail ?? details?.bannerImage ?? details?.coverImage ?? null,
    };
  });
  const normalizedEpisodeQuery = episodeQuery.trim().toLowerCase();
  const visibleEpisodeCards = [...episodeCards]
    .filter((item) => {
      if (!normalizedEpisodeQuery) return true;
      return (
        `episode ${item.index}`.toLowerCase().includes(normalizedEpisodeQuery) ||
        (item.title ?? "").toLowerCase().includes(normalizedEpisodeQuery)
      );
    })
    .sort((a, b) => (episodeSort === "newest" ? b.index - a.index : a.index - b.index));
  const activeState = episodesByMode[activeMode];
  const isAnyEpisodesLoading =
    episodesByMode.sub.status === "loading" || episodesByMode.dub.status === "loading";
  const allModesFailed =
    episodesByMode.sub.status === "error" && episodesByMode.dub.status === "error";
  const score = details?.averageScore ? (details.averageScore / 10).toFixed(1) : null;
  const sentenceCase = (v: string) => v.charAt(0) + v.slice(1).toLowerCase();
  /** "Fall 2026, 24 min, 8.5 rating, 12 episodes" (AniList sends upper-case enums). */
  const detailMeta = [
    details?.season && details?.seasonYear
      ? `${sentenceCase(details.season)} ${details.seasonYear}`
      : null,
    details?.duration ? `${details.duration} min` : null,
    score ? `${score} rating` : null,
    episodes.length > 0 ? `${episodes.length} episode${episodes.length === 1 ? "" : "s"}` : null,
  ].filter((x): x is string => Boolean(x));
  const STATUS_LABELS: Record<string, string> = {
    RELEASING: "Airing",
    FINISHED: "Finished",
    NOT_YET_RELEASED: "Upcoming",
    HIATUS: "On hiatus",
    CANCELLED: "Cancelled",
  };
  const statusLabel = details?.status ? (STATUS_LABELS[details.status] ?? null) : null;

  const heroImage = details?.bannerImage ?? details?.coverImage ?? null;
  const description = stripAniListDescription(details?.description);

  const heroBottomBlendGradient =
    "linear-gradient(to bottom, transparent 36%, hsl(var(--background) / 0.35) 58%, hsl(var(--background) / 0.82) 78%, hsl(var(--background)) 100%)";

  const heroLeftBlendGradient =
    "linear-gradient(to left, transparent 36%, hsl(var(--background) / 0.35) 58%, hsl(var(--background) / 0.82) 70%, hsl(var(--background)) 100%)";

  useEffect(() => {
    let cancelled = false;
    const sync = async () => {
      try {
        const all = await window.download.getDownloads();
        if (!cancelled) {
          const next: Record<string, "downloading" | "completed" | "error"> = {};
          for (const d of all) {
            if (d.showTitle === storageName) {
              next[`${d.mode}-${d.episodeIndex}`] =
                d.status === "completed"
                  ? "completed"
                  : d.status === "downloading" || d.status === "queued"
                    ? "downloading"
                    : "error";
            }
          }
          setDownloadMap(next);
        }
      } catch {
        // ignore
      }
    };
    void sync();
    const unsub = window.download.onProgress((item) => {
      if (item.showTitle === storageName) {
        setDownloadMap((prev) => ({
          ...prev,
          [`${item.mode}-${item.episodeIndex}`]:
            item.status === "completed"
              ? "completed"
              : item.status === "downloading" || item.status === "queued"
                ? "downloading"
                : "error",
        }));
      }
    });
    return () => {
      cancelled = true;
      unsub();
    };
  }, [storageName]);

  const handleDownloadEpisode = useCallback(
    async (
      episodeNumber: string,
      itemThumbnail: string | null,
      opts?: { batch?: boolean; mode?: AnimeMode; quality?: QualityChoice }
    ) => {
      const mode = opts?.mode ?? activeMode;
      const epKey = `${mode}-${episodeNumber}`;
      setDownloadMap((prev) => ({ ...prev, [epKey]: "downloading" }));
      try {
        const res = await window.streamProvider.getStreamUrl(
          details?.id || id,
          details?.providerId || anime?.providerId,
          episodeNumber,
          mode,
          providerFromQuery
        );
        const quality = pickQuality(res.qualities, opts?.quality);
        await window.download.startDownload({
          showId: String(details?.id || id),
          anilistId: anilistMediaId ?? undefined,
          history:
            details?.providerId || anime?.providerId
              ? {
                  provider: providerFromQuery ?? (await window.streamProvider.getActiveProvider()),
                  episode: {
                    id: String(details?.id || id),
                    providerId: String(details?.providerId || anime?.providerId),
                    title: {
                      english: details?.title.english ?? undefined,
                      romanji: details?.title.romaji ?? undefined,
                      native: details?.title.native ?? undefined,
                    },
                    thumbnail: itemThumbnail ?? details?.coverImage ?? null,
                    index: Number(episodeNumber),
                    mode,
                  },
                }
              : undefined,
          showTitle: storageName,
          episodeIndex: Number(episodeNumber),
          mode,
          url: res.url,
          referer: res.referer,
          qualityVariant: quality?.id,
          qualityLabel: quality?.label,
          thumbnail: itemThumbnail ?? details?.coverImage ?? details?.bannerImage,
          skipSaveDialog: opts?.batch === true,
        });
      } catch (err) {
        setDownloadMap((prev) => ({ ...prev, [epKey]: "error" }));
      }
    },
    [
      activeMode,
      details?.id,
      details?.providerId,
      details?.coverImage,
      details?.bannerImage,
      id,
      anime?.providerId,
      storageName,
    ]
  );

  /** Episodes waiting on the download options dialog (one, or a multi-select batch). */
  const [downloadRequest, setDownloadRequest] = useState<Array<{
    episode: string;
    thumbnail: string | null;
  }> | null>(null);

  /** Single-episode dialog: the episode's real renditions for a mode. */
  const fetchDownloadQualities = useCallback(
    async (mode: AnimeMode) => {
      const episode = downloadRequest?.[0]?.episode;
      if (!episode) return [];
      const res = await window.streamProvider.getStreamUrl(
        details?.id || id,
        details?.providerId || anime?.providerId,
        episode,
        mode,
        providerFromQuery
      );
      return res.qualities ?? [];
    },
    [downloadRequest, details?.id, details?.providerId, id, anime?.providerId, providerFromQuery]
  );

  // Progress per episode from local history, matched on this show's provider id.
  const showProviderId = details?.providerId || anime?.providerId;
  const progressByKey = new Map<string, number>();
  for (const entry of historyEntries) {
    if (!showProviderId || entry.episode.providerId !== showProviderId) continue;
    if (entry.totalDurationMs <= 0) continue;
    const key = `${entry.episode.mode}-${entry.episode.index}`;
    const ratio = entry.currentDurationMs / entry.totalDurationMs;
    progressByKey.set(key, Math.max(progressByKey.get(key) ?? 0, ratio));
  }
  // Latest episode started from this show (any mode), for "Continue episode N".
  const resumeEntry = historyEntries
    .filter((e) => showProviderId && e.episode.providerId === showProviderId)
    .sort((a, b) => b.timestamp - a.timestamp)[0];
  /** Episodes up to this number count as watched on AniList. */
  const anilistProgress = details?.anilistListEntry?.progress ?? 0;
  // Where to pick up: the latest episode started here (or the one after it,
  // if it was finished), or the episode after AniList's progress when another
  // device got further.
  const localFinished =
    resumeEntry != null &&
    resumeEntry.totalDurationMs > 0 &&
    resumeEntry.currentDurationMs / resumeEntry.totalDurationMs >= watchedRatio();
  const localTarget = resumeEntry ? resumeEntry.episode.index + (localFinished ? 1 : 0) : 0;
  const pickUpAt = Math.max(localTarget, anilistProgress > 0 ? anilistProgress + 1 : 0);
  const resumeEpisode =
    pickUpAt > 0 && episodes.includes(String(pickUpAt)) ? String(pickUpAt) : null;
  /** Mid-way through that episode on this computer (else it starts fresh). */
  const resumingMidway =
    resumeEpisode != null && !localFinished && resumeEntry?.episode.index === pickUpAt;
  const episodeWatchState = (index: number) => {
    const progress = progressByKey.get(`${activeMode}-${index}`) ?? 0;
    // The watched threshold (Settings, 85% by default): the rest is usually the ending song.
    return { progress, watched: progress >= watchedRatio() || index <= anilistProgress };
  };

  // Seasons in airing order: prequels, this show, sequels.
  const seasonOrder = (s: AniListRelatedMedia) =>
    (s.media.seasonYear ?? 0) * 10 +
    ["WINTER", "SPRING", "SUMMER", "FALL"].indexOf(s.media.season ?? "");
  const seasons = details?.seasons ?? [];
  const prequels = seasons
    .filter((s) => s.relationType === "PREQUEL")
    .sort((a, b) => seasonOrder(a) - seasonOrder(b));
  const sequels = seasons
    .filter((s) => s.relationType === "SEQUEL")
    .sort((a, b) => seasonOrder(a) - seasonOrder(b));

  const openSeason = async (season: AniListRelatedMedia) => {
    setOpeningSeasonId(season.media.id);
    setSeasonError(null);
    try {
      const resolved = await resolveProviderForAniListMedia(season.media);
      if (!resolved) {
        setSeasonError(
          `"${anilistMediaTitle(season.media, titleLanguage)}" isn't available from your stream source.`
        );
        return;
      }
      void navigate(showPathForResolved(season.media.id, resolved));
    } catch {
      setSeasonError(
        `Couldn't open "${anilistMediaTitle(season.media, titleLanguage)}". Try again.`
      );
    } finally {
      setOpeningSeasonId(null);
    }
  };

  const renderSeasonCard = (season: AniListRelatedMedia) => {
    const cover = anilistCoverUrl(season.media);
    const label =
      season.media.format === "MOVIE"
        ? "Movie"
        : season.relationType === "PREQUEL"
          ? "Previous"
          : "Next";
    return (
      <li key={season.media.id} className="shrink-0">
        <button
          type="button"
          onClick={() => void openSeason(season)}
          disabled={openingSeasonId != null}
          className="group flex w-64 items-center gap-3 rounded-xl border border-border p-2 text-left transition-colors hover:border-primary/60 hover:bg-accent disabled:cursor-wait"
        >
          <span className="relative h-16 w-12 shrink-0 overflow-hidden rounded-lg bg-muted">
            <FallbackImage
              sources={[cover, season.media.coverImage?.large]}
              className="h-full w-full object-cover"
            />
            {openingSeasonId === season.media.id ? (
              <span className="absolute inset-0 flex items-center justify-center bg-black/60">
                <Loader2 className="h-4 w-4 animate-spin text-white" />
              </span>
            ) : null}
          </span>
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="text-xs text-muted-foreground">
              {label}
              {season.media.seasonYear ? `, ${season.media.seasonYear}` : ""}
            </span>
            <span className="line-clamp-2 text-sm font-medium group-hover:text-primary">
              {anilistMediaTitle(season.media, titleLanguage)}
            </span>
          </span>
        </button>
      </li>
    );
  };

  const episodeKey = (episode: string) => `${activeMode}-${episode}`;
  const isDownloadable = (episode: string) => {
    const status = downloadMap[episodeKey(episode)];
    return !status || status === "error";
  };
  const selectedCards = episodeCards
    .filter((card) => selectedKeys.has(episodeKey(card.episode)))
    .sort((a, b) => a.index - b.index);
  const selectedDownloadable = selectedCards.filter((card) => isDownloadable(card.episode));
  const allVisibleSelected =
    visibleEpisodeCards.length > 0 &&
    visibleEpisodeCards.every((card) => selectedKeys.has(episodeKey(card.episode)));

  const exitSelectMode = () => {
    setSelectMode(false);
    setSelectedKeys(new Set());
    lastSelectedRef.current = null;
  };

  const toggleSelected = (episode: string, shiftKey: boolean) => {
    const key = episodeKey(episode);
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      const anchor = lastSelectedRef.current;
      if (shiftKey && anchor) {
        // Select everything between the last click and this one, in on-screen order.
        const order = visibleEpisodeCards.map((c) => episodeKey(c.episode));
        const from = order.indexOf(anchor);
        const to = order.indexOf(key);
        if (from !== -1 && to !== -1) {
          const [lo, hi] = from < to ? [from, to] : [to, from];
          for (const k of order.slice(lo, hi + 1)) next.add(k);
          return next;
        }
      }
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
    lastSelectedRef.current = key;
  };

  const toggleSelectAll = () => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      for (const card of visibleEpisodeCards) {
        if (allVisibleSelected) next.delete(episodeKey(card.episode));
        else next.add(episodeKey(card.episode));
      }
      return next;
    });
  };

  /** Queues the selected episodes that aren't downloaded or downloading yet. */
  const handleDownloadSelected = () => {
    const cards = selectedDownloadable;
    if (cards.length === 0) return;
    setDownloadRequest(cards.map((c) => ({ episode: c.episode, thumbnail: c.thumbnail })));
  };

  /**
   * Runs after the dialog. Episodes go to the app-wide queue (streams are looked
   * up one at a time); a multi-select download then opens the Downloads page,
   * where the whole batch shows under In Progress.
   */
  const runDownloads = (
    items: Array<{ episode: string; thumbnail: string | null }>,
    options: { mode: AnimeMode; quality: QualityChoice },
    fromSelection: boolean
  ) => {
    const batch = items.length > 1;
    // Show them as downloading right away, while they wait their turn.
    setDownloadMap((prev) => {
      const next = { ...prev };
      for (const item of items) next[`${options.mode}-${item.episode}`] = "downloading";
      return next;
    });
    queueDownloads(
      items.map((item) => ({
        key: `${storageName}|${options.mode}-${item.episode}`,
        showTitle: storageName,
        episodeIndex: Number(item.episode),
        mode: options.mode,
        thumbnail: item.thumbnail ?? details?.coverImage ?? null,
        start: () => handleDownloadEpisode(item.episode, item.thumbnail, { batch, ...options }),
      }))
    );
    if (fromSelection) {
      exitSelectMode();
      void navigate("/downloads");
    }
  };

  // Early exits come after every hook: React needs the same hook count on every render.
  if (!id) {
    return (
      <div className="container flex flex-col items-center justify-center gap-4 p-8">
        <p className="text-muted-foreground">No anime selected.</p>
        <Button type="button" variant="outline" onClick={goBack}>
          Back
        </Button>
      </div>
    );
  }

  if (loading && !details) {
    return <ShowDetailsSkeleton onBack={goBack} />;
  }

  if (error && !details) {
    return (
      <div className="container flex flex-col items-center justify-center gap-4 p-8">
        <p className="text-destructive text-sm" role="alert">
          {error}
        </p>
        <Button type="button" variant="outline" onClick={goBack}>
          Back
        </Button>
      </div>
    );
  }

  // Follow: only for shows that will still air episodes.
  const canFollow =
    anilistMediaId != null &&
    (details?.status === "RELEASING" ||
      details?.status === "NOT_YET_RELEASED" ||
      details?.status === "HIATUS");
  const following = isFollowing(anilistMediaId);
  const toggleFollow = async () => {
    if (anilistMediaId == null) return;
    setFollowBusy(true);
    try {
      if (following) {
        await window.notifications.unfollow(anilistMediaId);
      } else {
        await window.notifications.follow({
          anilistId: anilistMediaId,
          title: displayName,
          coverUrl: details?.coverImage ?? null,
          providerId: details?.providerId || anime?.providerId || "",
          provider: providerFromQuery,
        });
      }
    } finally {
      setFollowBusy(false);
    }
  };

  // Episode popup: open when the clicked episode exists for this show in that mode.
  const promptMode: AnimeMode = intendedMode ?? "sub";
  const promptEpisodes = promptMode === "sub" ? subEpisodes : dubEpisodes;
  const promptOpen =
    intendedEpisode != null &&
    dismissedPrompt !== location.search &&
    promptEpisodes.includes(intendedEpisode);
  const promptRich = (details?.episodes[promptMode] ?? []).find(
    (e) => String(e.index) === intendedEpisode
  );

  /** Drop ep/mode from the URL so Back or a refresh doesn't reopen the popup. */
  const clearIntendedEpisode = () => {
    const params = new URLSearchParams(location.search);
    params.delete("ep");
    params.delete("mode");
    const search = params.toString();
    void navigate(
      { pathname: location.pathname, search: search ? `?${search}` : "" },
      {
        replace: true,
        // Keep the show info passed from the previous page (location.state is untyped).
        state: location.state as unknown,
      }
    );
  };

  const dismissPrompt = () => {
    setDismissedPrompt(location.search);
    clearIntendedEpisode();
  };

  const playIntended = () => {
    if (!intendedEpisode) return;
    setDismissedPrompt(location.search);
    // Replace first, so Back from the player returns to the show page without the popup.
    clearIntendedEpisode();
    playEpisode(intendedEpisode, promptMode);
  };

  return (
    <div className="relative mx-auto flex w-full max-w-[1600px] flex-col gap-0 p-6 md:p-8">
      <DownloadOptionsDialog
        open={downloadRequest != null}
        onOpenChange={(open) => {
          if (!open) setDownloadRequest(null);
        }}
        episodes={downloadRequest?.map((r) => r.episode) ?? []}
        showTitle={displayName}
        availableModes={{
          sub: (downloadRequest ?? []).every((r) => subEpisodes.includes(r.episode)),
          dub: (downloadRequest ?? []).every((r) => dubEpisodes.includes(r.episode)),
        }}
        defaultMode={activeMode}
        fetchQualities={fetchDownloadQualities}
        episodeMinutes={details?.duration ?? null}
        onConfirm={(options) => {
          runDownloads(downloadRequest ?? [], options, selectMode);
        }}
      />
      <Dialog
        open={promptOpen}
        onOpenChange={(open) => {
          if (!open) dismissPrompt();
        }}
      >
        <DialogContent className="max-w-md gap-0 overflow-hidden p-0">
          <div className="relative aspect-video w-full bg-muted">
            <FallbackImage
              sources={[promptRich?.thumbnail, details?.bannerImage, details?.coverImage]}
              className="h-full w-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-background via-background/30 to-transparent" />
            <button
              type="button"
              onClick={playIntended}
              aria-label={`Play episode ${intendedEpisode ?? ""}`}
              className="group absolute inset-0 flex items-center justify-center"
            >
              <span className="flex h-14 w-14 items-center justify-center rounded-full bg-white/90 text-black shadow-xl transition-transform duration-200 group-hover:scale-110 motion-reduce:transition-none">
                <Play className="ml-1 h-6 w-6 fill-current" />
              </span>
            </button>
          </div>
          <div className="flex flex-col gap-4 p-5">
            <DialogHeader className="space-y-1 text-left">
              <DialogTitle className="text-lg leading-snug">
                Episode {intendedEpisode}
                {promptRich?.title ? `: ${promptRich.title}` : ""}
              </DialogTitle>
              <DialogDescription>
                {displayName}
                {promptMode === "dub" ? ", dubbed" : ""}
              </DialogDescription>
            </DialogHeader>
            <div className="flex gap-2">
              <Button
                type="button"
                onClick={playIntended}
                className="h-10 flex-1 gap-2 rounded-full font-semibold"
              >
                <Play className="h-4 w-4 fill-current" />
                Play episode {intendedEpisode}
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={dismissPrompt}
                className="h-10 rounded-full"
              >
                Browse episodes
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
      {/* Banner header: poster on the left overlaps the banner's bottom edge. */}
      <div className="relative -mx-6 -mt-6 md:-mx-8 md:-mt-8">
        <div className="absolute inset-0 overflow-hidden" aria-hidden>
          {heroImage ? (
            <>
              <img
                src={heroImage}
                alt=""
                draggable={false}
                className="h-full w-full scale-105 object-cover object-center blur-[1px]"
              />
              <div className="absolute inset-0 bg-black/55" />
              <div className="absolute inset-0" style={{ background: heroBottomBlendGradient }} />
              <div className="absolute inset-0" style={{ background: heroLeftBlendGradient }} />
            </>
          ) : (
            <div className="h-full w-full bg-muted" />
          )}
        </div>

        <div className="relative z-10 flex flex-col gap-8 px-6 pb-8 pt-5 md:px-8">
          <button
            type="button"
            onClick={goBack}
            className="flex w-fit items-center gap-1.5 rounded-full bg-black/30 py-1.5 pl-2 pr-3 text-xs font-medium text-white/85 backdrop-blur-md transition-colors hover:bg-black/50 hover:text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back
          </button>

          <div className="flex items-end gap-8">
            {details?.coverImage ? (
              <div className="oa-reveal hidden aspect-[2/3] w-44 shrink-0 overflow-hidden rounded-2xl bg-muted shadow-2xl shadow-black/60 ring-1 ring-white/10 md:block xl:w-52">
                <FallbackImage
                  sources={[details.coverImage, details.bannerImage]}
                  className="h-full w-full object-cover"
                />
              </div>
            ) : null}

            <div className="flex min-w-0 max-w-3xl flex-col gap-3 pb-1">
              {statusLabel ? (
                <span
                  className={cn(
                    "oa-reveal flex w-fit items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium",
                    details?.status === "RELEASING"
                      ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                      : "bg-foreground/10 text-foreground/75"
                  )}
                >
                  {details?.status === "RELEASING" ? (
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400 motion-reduce:animate-none" />
                  ) : null}
                  {statusLabel}
                </span>
              ) : null}
              <h1
                className="oa-reveal text-balance text-3xl font-bold leading-[1.08] tracking-tight text-foreground md:text-4xl xl:text-5xl"
                style={{ ["--d" as string]: "60ms" }}
              >
                {displayName}
              </h1>
              {detailMeta.length > 0 ? (
                <p
                  className="oa-reveal text-sm text-foreground/75"
                  style={{ ["--d" as string]: "120ms" }}
                >
                  {detailMeta.join(", ")}
                </p>
              ) : null}
              {description ? (
                <p
                  className="oa-reveal line-clamp-3 max-w-2xl text-sm leading-relaxed text-foreground/70"
                  style={{ ["--d" as string]: "180ms" }}
                  title={description}
                >
                  {description}
                </p>
              ) : null}
              <div
                className="oa-reveal flex flex-wrap items-center gap-2 pt-2"
                style={{ ["--d" as string]: "240ms" }}
              >
                <Button
                  type="button"
                  size="lg"
                  onClick={() => {
                    const target = resumeEpisode ?? episodes[0];
                    if (target) playEpisode(target);
                  }}
                  disabled={!episodes[0]}
                  className="h-11 gap-2 rounded-full px-6 font-semibold"
                >
                  <Play className="h-4 w-4 fill-current" />
                  {resumeEpisode
                    ? resumingMidway
                      ? `Continue episode ${resumeEpisode}`
                      : `Play episode ${resumeEpisode}`
                    : "Watch now"}
                </Button>
                {canFollow && anilistMediaId != null ? (
                  <Button
                    type="button"
                    size="lg"
                    variant={following ? "secondary" : "outline"}
                    disabled={followBusy}
                    aria-pressed={following}
                    onClick={() => void toggleFollow()}
                    title={
                      following
                        ? "You'll be notified when a new episode airs. Click to stop."
                        : "Get notified when a new episode airs"
                    }
                    className="h-11 gap-2 rounded-full px-5"
                  >
                    {following ? (
                      <BellRing className="h-4 w-4 fill-current" />
                    ) : (
                      <Bell className="h-4 w-4" />
                    )}
                    {following ? "Following" : "Follow"}
                  </Button>
                ) : null}
                {hasAniListId && anilistMediaId != null && (
                  <AniListListControls
                    mediaId={anilistMediaId}
                    listEntryId={details?.anilistListEntry?.id}
                    listStatus={
                      details?.anilistListEntry?.status as AniListMediaListStatus | undefined
                    }
                    isFavourite={details?.anilistIsFavourite}
                  />
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {prequels.length + sequels.length > 0 ? (
        <section aria-labelledby="seasons-heading" className="pt-6 md:pt-8">
          <h2 id="seasons-heading" className="mb-3 text-lg font-semibold">
            Seasons
          </h2>
          <ol className="flex gap-3 overflow-x-auto pb-1">
            {prequels.map(renderSeasonCard)}
            <li className="shrink-0">
              <div
                aria-current="true"
                className="flex h-full w-64 items-center gap-3 rounded-xl border-2 border-primary bg-primary/5 p-2"
              >
                <span className="h-16 w-12 shrink-0 overflow-hidden rounded-lg bg-muted">
                  {details?.coverImage ? (
                    <img
                      src={details.coverImage}
                      alt=""
                      draggable={false}
                      className="h-full w-full object-cover"
                    />
                  ) : null}
                </span>
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-xs text-primary">
                    Watching now{details?.seasonYear ? `, ${details.seasonYear}` : ""}
                  </span>
                  <span className="line-clamp-2 text-sm font-medium">{displayName}</span>
                </span>
              </div>
            </li>
            {sequels.map(renderSeasonCard)}
          </ol>
          {seasonError ? <p className="mt-2 text-sm text-destructive">{seasonError}</p> : null}
        </section>
      ) : null}

      <section className="text-foreground pt-6 md:pt-8">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="relative w-full md:max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={episodeQuery}
              onChange={(event) => setEpisodeQuery(event.target.value)}
              placeholder="Search episodes..."
              className="h-10 bg-background/90 pl-9"
            />
          </div>

          <div className="flex w-full gap-2 md:w-auto">
            {tabs.length > 0 && (
              <Tabs
                value={activeMode}
                onValueChange={(value) => {
                  if (value === "sub" || value === "dub") setActiveMode(value);
                }}
              >
                <TabsList>
                  {tabs.map((mode) => (
                    <TabsTrigger key={mode} value={mode} className="capitalize">
                      {mode}
                    </TabsTrigger>
                  ))}
                </TabsList>
              </Tabs>
            )}
            {episodes.length > 0 ? (
              <Button
                type="button"
                variant={selectMode ? "secondary" : "outline"}
                className="h-10 gap-2"
                aria-pressed={selectMode}
                onClick={() => {
                  if (selectMode) exitSelectMode();
                  else setSelectMode(true);
                }}
                title="Select episodes to download"
              >
                {selectMode ? <X className="h-4 w-4" /> : <CheckSquare className="h-4 w-4" />}
                {selectMode ? "Cancel" : "Select"}
              </Button>
            ) : null}
            <Select
              value={episodeSort}
              onValueChange={(value) => setEpisodeSort(value as EpisodeSort)}
            >
              <SelectTrigger className="h-10 w-[130px]">
                <SelectValue placeholder="Sort" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="newest">Newest</SelectItem>
                <SelectItem value="oldest">Oldest</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="mt-4">
          {isAnyEpisodesLoading && (
            <p className="text-sm text-muted-foreground">Loading episodes…</p>
          )}
          {!isAnyEpisodesLoading && activeState.status === "error" && (
            <p className="text-sm text-destructive">{activeState.message}</p>
          )}
          {!isAnyEpisodesLoading &&
            tabs.length === 0 &&
            !allModesFailed &&
            (details && !details.providerId ? (
              // Opened from AniList data (Home, Schedule) with no stream source match.
              <div className="flex flex-col items-start gap-3 rounded-xl border border-dashed border-border p-5">
                <p className="text-sm font-medium">Not streaming yet</p>
                <p className="text-sm text-muted-foreground">
                  {details.status === "NOT_YET_RELEASED"
                    ? `Episodes will show here once it starts airing${
                        details.season && details.seasonYear
                          ? ` (${details.season.charAt(0)}${details.season.slice(1).toLowerCase()} ${details.seasonYear})`
                          : ""
                      }.`
                    : "None of your stream sources has this show yet."}
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="rounded-full"
                  onClick={() =>
                    void navigate({
                      pathname: "/search",
                      search: `?q=${encodeURIComponent(displayName)}`,
                    })
                  }
                >
                  Search sources
                </Button>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">No episodes available.</p>
            ))}
          {!isAnyEpisodesLoading && allModesFailed && (
            <p className="text-sm text-destructive">
              Failed to load episodes for both sub and dub.
            </p>
          )}
          {visibleEpisodeCards.length > 0 && (
            <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {visibleEpisodeCards.map((item) => {
                const { episode, index, thumbnail, title } = item;
                const isPlaying = playingEpisode === episode;
                return (
                  <li key={`${activeMode}-${episode}`} className="w-full">
                    <EpisodeCard
                      thumbnailUrl={thumbnail}
                      fallbackThumbnailUrl={details?.coverImage ?? details?.bannerImage}
                      episodeIndex={index}
                      subtitle={title}
                      onClick={(event) => {
                        if (selectMode) toggleSelected(episode, event.shiftKey);
                        else playEpisode(episode);
                      }}
                      onDownload={() => {
                        setDownloadRequest([{ episode, thumbnail }]);
                      }}
                      downloadStatus={downloadMap[`${activeMode}-${episode}`] || "idle"}
                      disabled={isPlaying && !selectMode}
                      selectable={selectMode}
                      selected={selectMode && selectedKeys.has(episodeKey(episode))}
                      progress={episodeWatchState(index).progress}
                      watched={episodeWatchState(index).watched}
                      layout="grid"
                    />
                  </li>
                );
              })}
            </ul>
          )}
          {!isAnyEpisodesLoading && visibleEpisodeCards.length === 0 && episodes.length > 0 && (
            <p className="text-sm text-muted-foreground">No matching episodes.</p>
          )}
        </div>

        {selectMode ? (
          <div
            role="toolbar"
            aria-label="Selected episodes"
            className="sticky bottom-6 z-20 mx-auto mt-6 flex w-fit max-w-full flex-wrap items-center gap-2 rounded-2xl border border-border bg-background/90 p-2 pl-4 shadow-2xl shadow-black/40 backdrop-blur-xl animate-in fade-in-0 slide-in-from-bottom-4 duration-200 ease-out motion-reduce:animate-none"
          >
            <span className="text-sm tabular-nums" aria-live="polite">
              {selectedCards.length === 0
                ? "Click episodes to select them. Shift+click selects a range."
                : `${selectedCards.length} selected`}
            </span>
            <Button type="button" variant="ghost" size="sm" onClick={toggleSelectAll}>
              {allVisibleSelected ? "Deselect all" : "Select all"}
            </Button>
            <Button
              type="button"
              size="sm"
              className="gap-2"
              disabled={selectedDownloadable.length === 0}
              onClick={() => {
                handleDownloadSelected();
              }}
              title={
                selectedCards.length > selectedDownloadable.length
                  ? "Episodes already downloaded or downloading are skipped"
                  : undefined
              }
            >
              <Download className="h-4 w-4" />
              Download{selectedDownloadable.length > 0 ? ` ${selectedDownloadable.length}` : ""}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              onClick={exitSelectMode}
              aria-label="Exit selection"
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        ) : null}
      </section>
    </div>
  );
}
