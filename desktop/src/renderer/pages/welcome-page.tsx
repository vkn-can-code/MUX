import { ArrowRight, Play, X } from "lucide-react";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";

import { FallbackImage } from "@/renderer/components/fallback-image";
import { HomeHeroCarousel } from "@/renderer/components/home-hero-carousel";
import { HorizontalCarousel } from "@/renderer/components/horizontal-carousel";
import { PinnedIssuesBanner } from "@/renderer/components/pinned-issues-banner";
import { Skeleton } from "@/renderer/components/ui/skeleton";
import { usePinnedGithubIssues } from "@/renderer/hooks/use-pinned-github-issues";
import { useResumeHistoryEntry } from "@/renderer/hooks/use-resume-history-entry";
import { useWelcomeRecentlyUploaded } from "@/renderer/hooks/use-welcome-recent-uploads";
import { useWelcomeRecentlyWatched } from "@/renderer/hooks/use-welcome-recently-watched";
import {
  anilistCoverUrl,
  anilistMediaTitle,
  resolveProviderForAniListMedia,
  showPathForResolved,
} from "@/renderer/lib/anilist-helpers";
import { watchedRatio } from "@/renderer/lib/player-preferences";
import { cn } from "@/renderer/lib/utils";
import type {
  AniListAiringScheduleItem,
  AniListShowDetails,
  Episode,
  HistoryEntry,
} from "@/shared/types";

const RECENT_PAGE_SIZE = 18;
const AIRING_STRIP_LIMIT = 14;

function SectionHeader({
  title,
  action,
}: {
  title: string;
  action?: { label: string; to: string };
}) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <h2 className="text-xl font-semibold tracking-tight">{title}</h2>
      {action ? (
        <Link
          to={action.to}
          className="group inline-flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
        >
          {action.label}
          <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
        </Link>
      ) : null}
    </div>
  );
}

function RowSkeleton({ className, count = 6 }: { className: string; count?: number }) {
  return (
    <div className="flex gap-3 overflow-hidden" aria-busy="true" aria-label="Loading">
      {Array.from({ length: count }, (_, i) => (
        <Skeleton key={i} className={cn("shrink-0 rounded-2xl", className)} />
      ))}
    </div>
  );
}

function episodeTitle(entry: HistoryEntry): string {
  return (
    entry.episode.title.english ??
    entry.episode.title.romanji ??
    entry.episode.title.native ??
    "Untitled"
  );
}

/**
 * Continue-watching card: the art carries everything (title, episode, time left,
 * progress), so the row reads at a glance. Remove and play appear on hover.
 */
function ContinueCard({
  entry,
  onResume,
  onRemove,
}: {
  entry: HistoryEntry;
  onResume: () => void;
  onRemove: () => void;
}) {
  const ratio =
    entry.totalDurationMs > 0 ? Math.min(1, entry.currentDurationMs / entry.totalDurationMs) : 0;
  const minutesLeft = Math.max(
    0,
    Math.round((entry.totalDurationMs - entry.currentDurationMs) / 60000)
  );
  const finished = ratio >= watchedRatio();
  const status =
    entry.totalDurationMs <= 0
      ? "Not started"
      : finished
        ? `Up next: Episode ${entry.episode.index + 1}`
        : minutesLeft <= 1
          ? "Almost done"
          : `${minutesLeft} min left`;
  const title = episodeTitle(entry);

  return (
    <div data-carousel-item className="group relative w-80 shrink-0 2xl:w-96">
      <button
        type="button"
        onClick={onResume}
        aria-label={`Resume ${title}, episode ${entry.episode.index}. ${status}`}
        className="relative block aspect-video w-full overflow-hidden rounded-2xl bg-muted text-left ring-1 ring-border transition-[box-shadow] duration-200 hover:ring-2 hover:ring-foreground/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <FallbackImage
          sources={[entry.episode.thumbnail]}
          loading="lazy"
          decoding="async"
          className="h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.03] motion-reduce:transition-none"
        />
        <span className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/30 to-transparent" />

        {entry.episode.mode === "dub" ? (
          <span className="absolute left-3 top-3 rounded-md bg-white/90 px-1.5 py-0.5 text-[10px] font-semibold text-black">
            Dub
          </span>
        ) : null}

        {/* Play: appears on hover/focus by opacity + scale (composited). */}
        <span className="absolute inset-0 flex items-center justify-center">
          <span className="flex h-12 w-12 scale-90 items-center justify-center rounded-full bg-white/95 text-black opacity-0 shadow-xl transition-[opacity,transform] duration-200 group-hover:scale-100 group-hover:opacity-100 group-focus-within:scale-100 group-focus-within:opacity-100 motion-reduce:transition-none">
            <Play className="ml-0.5 h-5 w-5 fill-current" />
          </span>
        </span>

        <span className="absolute inset-x-0 bottom-0 flex flex-col gap-1 p-3.5 pb-4 text-white">
          <span className="line-clamp-1 text-[15px] font-semibold leading-tight">{title}</span>
          <span className="flex items-center gap-2 text-xs text-white/75">
            <span className="tabular-nums">Episode {entry.episode.index}</span>
            <span aria-hidden className="h-0.5 w-0.5 rounded-full bg-white/50" />
            <span className={cn(finished && "font-medium text-white")}>{status}</span>
          </span>
        </span>

        <span className="absolute inset-x-0 bottom-0 h-1.5 bg-white/15">
          <span
            className="block h-full rounded-r-full bg-white"
            style={{ width: `${Math.max(ratio > 0 ? 2 : 0, ratio * 100)}%` }}
          />
        </span>
      </button>

      <button
        type="button"
        onClick={onRemove}
        aria-label={`Remove ${title} from Continue watching`}
        title="Remove from Continue watching"
        className="absolute right-2.5 top-2.5 flex h-7 w-7 items-center justify-center rounded-full bg-black/60 text-white/85 opacity-0 backdrop-blur-sm transition-opacity duration-150 hover:bg-black/80 hover:text-white focus-visible:opacity-100 group-hover:opacity-100"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

function episodeTitleOf(episode: Episode): string {
  return episode.title.english ?? episode.title.romanji ?? episode.title.native ?? "Untitled";
}

function episodeKeyOf(episode: Episode): string {
  return `${episode.id || episode.providerId}-${episode.index}-${episode.mode}`;
}

/** Board size before "Show all": two columns of four. */
const BOARD_PREVIEW = 8;

/**
 * Lead tile: the newest episode of a show the user watches (else the newest).
 * The episode number is the headline, because it's the news. The blurred poster
 * backdrop is static, so it's rasterized once.
 */
function NewEpisodeLead({
  episode,
  watching,
  onOpen,
}: {
  episode: Episode;
  watching: boolean;
  onOpen: () => void;
}) {
  const title = episodeTitleOf(episode);
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`Play ${title}, episode ${episode.index}${episode.mode === "dub" ? ", dub" : ""}`}
      className="group relative isolate flex h-full min-h-[18rem] w-full overflow-hidden rounded-2xl text-left ring-1 ring-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      <span aria-hidden className="absolute inset-0 -z-10">
        {episode.thumbnail ? (
          <img
            src={episode.thumbnail}
            alt=""
            loading="lazy"
            decoding="async"
            draggable={false}
            className="h-full w-full scale-125 object-cover opacity-60 blur-2xl"
          />
        ) : null}
        <span className="absolute inset-0 bg-gradient-to-tr from-background via-background/85 to-background/20" />
      </span>

      <span className="flex w-full items-end gap-5 p-5">
        <span className="relative aspect-[2/3] w-28 shrink-0 overflow-hidden rounded-xl bg-muted shadow-2xl shadow-black/50 ring-1 ring-white/10 xl:w-32">
          <FallbackImage
            sources={[episode.thumbnail]}
            loading="lazy"
            decoding="async"
            className="h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.04] motion-reduce:transition-none"
          />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-2 pb-1">
          <span className="flex flex-wrap items-center gap-1.5">
            <span
              className={cn(
                "rounded-full px-2.5 py-0.5 text-[11px] font-semibold",
                watching
                  ? "bg-primary text-primary-foreground"
                  : "bg-foreground/10 text-foreground/80"
              )}
            >
              {watching ? "New for you" : "Just released"}
            </span>
            {episode.mode === "dub" ? (
              <span className="rounded-full border border-foreground/20 px-2 py-0.5 text-[11px] font-semibold text-foreground/70">
                Dub
              </span>
            ) : null}
          </span>
          <span className="flex flex-col">
            <span className="text-xs text-foreground/55">Episode</span>
            {/* Static gradient fill: painted once, no animation. */}
            <span className="bg-gradient-to-b from-foreground to-foreground/35 bg-clip-text text-[5.5rem] font-black leading-[0.85] tracking-tighter tabular-nums text-transparent">
              {episode.index}
            </span>
          </span>
          <span className="line-clamp-2 text-lg font-semibold leading-snug">{title}</span>
          <span className="mt-1 inline-flex w-fit items-center gap-2 rounded-full bg-foreground px-4 py-2 text-sm font-semibold text-background transition-colors group-hover:bg-primary group-hover:text-primary-foreground">
            <Play className="h-3.5 w-3.5 fill-current" />
            Play episode {episode.index}
          </span>
        </span>
      </span>
    </button>
  );
}

/**
 * Board row: poster stamped with the episode number, title, and tags. Hover tints
 * the row and reveals a play button by opacity + scale (composited, no repaint).
 */
function NewEpisodeRow({
  episode,
  watching,
  onOpen,
  className,
}: {
  episode: Episode;
  watching: boolean;
  onOpen: () => void;
  className?: string;
}) {
  const title = episodeTitleOf(episode);
  return (
    <li className={className}>
      <button
        type="button"
        onClick={onOpen}
        aria-label={`Play ${title}, episode ${episode.index}${episode.mode === "dub" ? ", dub" : ""}${watching ? ", you're watching" : ""}`}
        className="group flex w-full items-center gap-3 rounded-xl p-2 text-left transition-colors hover:bg-foreground/[0.06] focus-visible:bg-foreground/[0.06] focus-visible:outline-none"
      >
        <span
          className={cn(
            "relative h-[4.5rem] w-[3.25rem] shrink-0 overflow-hidden rounded-lg bg-muted ring-1",
            watching ? "ring-2 ring-primary" : "ring-border"
          )}
        >
          <FallbackImage
            sources={[episode.thumbnail]}
            loading="lazy"
            decoding="async"
            className="h-full w-full object-cover"
          />
          <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 to-transparent pb-0.5 pt-3 text-center text-[11px] font-bold tabular-nums text-white">
            {episode.index}
          </span>
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="line-clamp-2 text-[13px] font-medium leading-snug group-hover:text-primary">
            {title}
          </span>
          <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <span className="tabular-nums">Episode {episode.index}</span>
            {episode.mode === "dub" ? (
              <span className="rounded border border-border px-1 font-semibold">Dub</span>
            ) : null}
            {watching ? (
              <span className="flex items-center gap-1 font-medium text-primary">
                <span className="h-1.5 w-1.5 rounded-full bg-primary" />
                Watching
              </span>
            ) : null}
          </span>
        </span>
        <span className="flex h-8 w-8 shrink-0 scale-75 items-center justify-center rounded-full bg-foreground text-background opacity-0 transition-[opacity,transform] duration-200 group-hover:scale-100 group-hover:opacity-100 group-focus-visible:scale-100 group-focus-visible:opacity-100 motion-reduce:transition-none">
          <Play className="ml-0.5 h-3.5 w-3.5 fill-current" />
        </span>
      </button>
    </li>
  );
}

/** Today's airing episodes, upcoming first, from the cached AniList schedule. */
function useAiringToday() {
  const [items, setItems] = useState<AniListAiringScheduleItem[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setDate(end.getDate() + 1);
    void window.anilist
      .getAiringSchedule(Math.floor(start.getTime() / 1000), Math.floor(end.getTime() / 1000))
      .then((list) => {
        if (!cancelled) setItems(list);
      })
      .catch(() => {
        if (!cancelled) setItems([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return useMemo(() => {
    if (!items) return null;
    const now = Date.now() / 1000;
    const upcoming = items.filter((i) => i.airingAt > now);
    const aired = items.filter((i) => i.airingAt <= now).reverse();
    return [...upcoming, ...aired].slice(0, AIRING_STRIP_LIMIT);
  }, [items]);
}

function AiringChip({
  item,
  opening,
  onOpen,
}: {
  item: AniListAiringScheduleItem;
  opening: boolean;
  onOpen: () => void;
}) {
  const aired = item.airingAt * 1000 <= Date.now();
  const time = new Date(item.airingAt * 1000).toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
  return (
    <button
      type="button"
      data-carousel-item
      onClick={onOpen}
      disabled={opening}
      className={cn(
        "group flex w-64 shrink-0 items-center gap-3 rounded-xl border border-border bg-card/40 p-2 text-left transition-colors hover:border-primary/60 hover:bg-accent disabled:cursor-wait",
        aired && "opacity-70 hover:opacity-100"
      )}
    >
      <span className="h-14 w-10 shrink-0 overflow-hidden rounded-md bg-muted">
        <FallbackImage
          sources={[anilistCoverUrl(item.media), item.media.coverImage?.large]}
          loading="lazy"
          className="h-full w-full object-cover"
        />
      </span>
      <span className="flex min-w-0 flex-col">
        <span
          className={cn("text-xs tabular-nums", aired ? "text-muted-foreground" : "text-primary")}
        >
          {opening ? "Opening..." : aired ? `Aired ${time}` : time}
        </span>
        <span className="line-clamp-1 text-sm font-medium group-hover:text-primary">
          {anilistMediaTitle(item.media)}
        </span>
        <span className="text-xs text-muted-foreground">Episode {item.episode}</span>
      </span>
    </button>
  );
}

/** Season's most popular shows (AniList, cached in the main process with the hero). */
function useTopThisSeason(limit = 10) {
  const [shows, setShows] = useState<AniListShowDetails[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    void window.anilist
      .getPopularSeason()
      .then((media) => {
        if (!cancelled) setShows(media.filter((m) => m.id && !m.isAdult).slice(0, limit));
      })
      .catch(() => {
        if (!cancelled) setShows([]);
      });
    return () => {
      cancelled = true;
    };
  }, [limit]);
  return shows;
}

/**
 * Ranked card for the Top 10 grid. The numeral sits in a fixed-width slot, right
 * aligned, so every poster starts at the same x in its cell whatever the digits;
 * the poster overlaps the numeral's edge like a printed chart.
 */
function TopRankCard({
  show,
  rank,
  opening,
  onOpen,
}: {
  show: AniListShowDetails;
  rank: number;
  opening: boolean;
  onOpen: () => void;
}) {
  const title =
    show.title?.english ?? show.title?.userPreferred ?? show.title?.romaji ?? "Untitled";
  const score = show.averageScore ? (show.averageScore / 10).toFixed(1) : null;
  const tint = show.coverImage?.color ?? "hsl(var(--primary))";
  return (
    <button
      type="button"
      onClick={onOpen}
      disabled={opening}
      aria-label={`Number ${rank}: ${title}`}
      className="group flex w-full min-w-0 items-end text-left focus-visible:outline-none disabled:cursor-wait"
      style={{ ["--rank-tint" as string]: tint }}
    >
      <span
        aria-hidden
        className={cn(
          "w-[4.5rem] shrink-0 select-none text-right font-black leading-[0.78] tracking-tighter text-transparent transition-[-webkit-text-stroke-color] duration-300 xl:w-20",
          "[-webkit-text-stroke:2px_hsl(var(--foreground)/0.28)] group-hover:[-webkit-text-stroke-color:var(--rank-tint)] group-focus-visible:[-webkit-text-stroke-color:var(--rank-tint)]",
          // Two digits are condensed so "10" fits the same slot as "1".
          rank >= 10
            ? "text-[5.5rem] tracking-[-0.12em] xl:text-[6.25rem]"
            : "text-[7.5rem] xl:text-[8.5rem]"
        )}
      >
        {rank}
      </span>
      <span className="relative -ml-3 min-w-0 flex-1">
        <span className="relative block aspect-[2/3] overflow-hidden rounded-xl bg-muted shadow-xl shadow-black/40 ring-1 ring-white/10 transition-transform duration-300 ease-out group-hover:-translate-y-1.5 group-focus-visible:-translate-y-1.5 group-focus-visible:ring-2 group-focus-visible:ring-primary motion-reduce:transition-none">
          <FallbackImage
            sources={[show.coverImage?.extraLarge, show.coverImage?.large]}
            loading="lazy"
            decoding="async"
            className="h-full w-full object-cover"
          />
          {opening ? (
            <span className="absolute inset-0 flex items-center justify-center bg-black/60 text-xs text-white">
              Opening...
            </span>
          ) : null}
        </span>
        <span className="mt-2 line-clamp-1 text-sm font-medium group-hover:text-primary">
          {title}
        </span>
        <span className="block truncate text-xs text-muted-foreground">
          {[score ? `${score} rating` : null, show.genres?.[0]].filter(Boolean).join(", ") ||
            "\u00a0"}
        </span>
      </span>
    </button>
  );
}

export function WelcomePage() {
  const navigate = useNavigate();
  const { resumeHistoryEntry, disabledProviderDialog } = useResumeHistoryEntry();
  const { recentUploads, recentUploadsLoading } = useWelcomeRecentlyUploaded(RECENT_PAGE_SIZE);
  const { recentlyWatched, recentlyWatchedLoading, removeShow } = useWelcomeRecentlyWatched();
  const { issues: pinnedIssues } = usePinnedGithubIssues();
  const airingToday = useAiringToday();
  const topThisSeason = useTopThisSeason();
  const [openingTopId, setOpeningTopId] = useState<number | null>(null);
  const [tint, setTint] = useState<string | null>(null);
  const [openingAiringId, setOpeningAiringId] = useState<number | null>(null);

  /** Opens the show page, which offers this episode in a popup (Play goes to the player). */
  const openRecentAnime = useCallback(
    (episode: Episode) => {
      const params = new URLSearchParams({
        providerId: episode.providerId,
        ep: String(episode.index),
        mode: episode.mode,
      });
      navigate(
        `/show/${encodeURIComponent(episode.id || episode.providerId)}?${params.toString()}`
      );
    },
    [navigate]
  );

  const openAiring = async (item: AniListAiringScheduleItem) => {
    setOpeningAiringId(item.id);
    try {
      const resolved = await resolveProviderForAniListMedia(item.media);
      if (!resolved) {
        navigate("/schedule");
        return;
      }
      const path = showPathForResolved(item.media.id, resolved);
      // Aired episodes get the play popup; upcoming ones just open the show.
      const aired = item.airingAt * 1000 <= Date.now();
      navigate(aired ? `${path}&ep=${item.episode}&mode=sub` : path);
    } finally {
      setOpeningAiringId(null);
    }
  };

  const openTop = async (show: AniListShowDetails) => {
    if (!show.id) return;
    setOpeningTopId(show.id);
    try {
      const resolved = await resolveProviderForAniListMedia({
        id: show.id,
        title: show.title,
        coverImage: show.coverImage,
      });
      // No stream source has it yet: still open its title page (from AniList).
      navigate(resolved ? showPathForResolved(show.id, resolved) : `/show/${show.id}`);
    } finally {
      setOpeningTopId(null);
    }
  };

  const [episodeFilter, setEpisodeFilter] = useState<"all" | "sub" | "dub">("all");
  /** Shows the user has been watching, for the "Watching" highlight. */
  const watchingShowIds = useMemo(
    () => new Set(recentlyWatched.map((e) => e.episode.providerId)),
    [recentlyWatched]
  );
  const episodeCounts = useMemo(
    () => ({
      all: recentUploads.length,
      sub: recentUploads.filter((e) => e.mode === "sub").length,
      dub: recentUploads.filter((e) => e.mode === "dub").length,
    }),
    [recentUploads]
  );
  const [showAllUploads, setShowAllUploads] = useState(false);
  const visibleUploads = useMemo(
    () =>
      episodeFilter === "all"
        ? recentUploads
        : recentUploads.filter((e) => e.mode === episodeFilter),
    [recentUploads, episodeFilter]
  ); /** Lead: newest episode of a show the user watches, else simply the newest. */
  const leadUpload = useMemo(
    () => visibleUploads.find((e) => watchingShowIds.has(e.providerId)) ?? visibleUploads[0],
    [visibleUploads, watchingShowIds]
  );
  const boardUploads = useMemo(
    () => visibleUploads.filter((e) => e !== leadUpload),
    [visibleUploads, leadUpload]
  );

  return (
    <div className="relative isolate w-full">
      {disabledProviderDialog}
      {/* Ambient glow in the featured show's key color; follows the hero slide. */}
      {tint ? (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[820px] transform-gpu opacity-30 blur-3xl"
          style={{
            background: `radial-gradient(ellipse 60% 50% at 20% 30%, ${tint}, transparent 70%)`,
          }}
        />
      ) : null}

      {pinnedIssues.length > 0 ? <PinnedIssuesBanner issues={pinnedIssues} /> : null}
      <HomeHeroCarousel onTintChange={setTint} />

      <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-10 px-8 pb-12 pt-2 md:px-12">
        {recentlyWatchedLoading || recentlyWatched.length > 0 ? (
          <section className="flex flex-col gap-4" aria-label="Continue watching">
            <SectionHeader
              title="Continue watching"
              action={{ label: "History", to: "/history" }}
            />
            {recentlyWatchedLoading ? (
              <RowSkeleton className="aspect-video w-80" count={4} />
            ) : (
              <HorizontalCarousel pageSize={3}>
                {recentlyWatched.map((entry) => (
                  <ContinueCard
                    key={entry.id}
                    entry={entry}
                    onResume={() => resumeHistoryEntry(entry)}
                    onRemove={() => void removeShow(entry)}
                  />
                ))}
              </HorizontalCarousel>
            )}
          </section>
        ) : null}

        {airingToday == null || airingToday.length > 0 ? (
          <section className="flex flex-col gap-4" aria-label="Airing today">
            <SectionHeader
              title="Airing today"
              action={{ label: "Full schedule", to: "/schedule" }}
            />
            {airingToday == null ? (
              <RowSkeleton className="h-[72px] w-64" count={5} />
            ) : (
              <HorizontalCarousel pageSize={3}>
                {airingToday.map((item) => (
                  <AiringChip
                    key={item.id}
                    item={item}
                    opening={openingAiringId === item.id}
                    onOpen={() => void openAiring(item)}
                  />
                ))}
              </HorizontalCarousel>
            )}
          </section>
        ) : null}

        <section className="flex flex-col gap-4" aria-label="New episodes">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-4">
              <h2 className="text-xl font-semibold tracking-tight">New episodes</h2>
              {/* Only offer the filter when both kinds are present. */}
              {episodeCounts.sub > 0 && episodeCounts.dub > 0 ? (
                <div
                  role="tablist"
                  aria-label="Filter new episodes"
                  className="flex rounded-full border border-border p-0.5 text-xs"
                >
                  {(["all", "sub", "dub"] as const).map((key) => (
                    <button
                      key={key}
                      type="button"
                      role="tab"
                      aria-selected={episodeFilter === key}
                      onClick={() => {
                        setEpisodeFilter(key);
                        setShowAllUploads(false);
                      }}
                      className={cn(
                        "rounded-full px-3 py-1 transition-colors",
                        episodeFilter === key
                          ? "bg-foreground text-background"
                          : "text-muted-foreground hover:text-foreground"
                      )}
                    >
                      {key === "all" ? "All" : key === "sub" ? "Sub" : "Dub"}
                      <span className="ml-1 tabular-nums opacity-60">{episodeCounts[key]}</span>
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
            <Link
              to="/search"
              className="group inline-flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
            >
              Search
              <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
            </Link>
          </div>
          {recentUploadsLoading ? (
            <div className="grid gap-4 lg:grid-cols-[minmax(20rem,0.9fr)_2fr]" aria-busy="true">
              <Skeleton className="h-[17rem] rounded-2xl" />
              <div className="grid gap-x-4 gap-y-1 md:grid-cols-2">
                {Array.from({ length: BOARD_PREVIEW }, (_, i) => (
                  <Skeleton key={i} className="h-20 rounded-xl" />
                ))}
              </div>
            </div>
          ) : visibleUploads.length > 0 ? (
            <div className="grid gap-4 lg:grid-cols-[minmax(20rem,0.9fr)_2fr]">
              {leadUpload ? (
                <NewEpisodeLead
                  episode={leadUpload}
                  watching={watchingShowIds.has(leadUpload.providerId)}
                  onOpen={() => openRecentAnime(leadUpload)}
                />
              ) : null}
              <div className="flex flex-col gap-1 rounded-2xl bg-card/40 p-2 ring-1 ring-border/60">
                <ul className="grid gap-x-2 gap-y-0.5 md:grid-cols-2">
                  {(showAllUploads ? boardUploads : boardUploads.slice(0, BOARD_PREVIEW)).map(
                    (episode, i) => (
                      <NewEpisodeRow
                        key={episodeKeyOf(episode)}
                        episode={episode}
                        watching={watchingShowIds.has(episode.providerId)}
                        onOpen={() => openRecentAnime(episode)}
                        // Rows added by "Show all" fade in, so the expansion is visible.
                        className={cn(
                          i >= BOARD_PREVIEW &&
                            "animate-in fade-in-0 slide-in-from-top-1 duration-300 motion-reduce:animate-none"
                        )}
                      />
                    )
                  )}
                </ul>
                {boardUploads.length > BOARD_PREVIEW ? (
                  <button
                    type="button"
                    onClick={() => setShowAllUploads((v) => !v)}
                    aria-expanded={showAllUploads}
                    className="mx-2 mb-1 mt-1 self-stretch rounded-xl border border-dashed border-border py-2 text-sm text-muted-foreground transition-colors hover:border-foreground/30 hover:text-foreground"
                  >
                    {showAllUploads
                      ? "Show fewer"
                      : `Show all ${boardUploads.length + (leadUpload ? 1 : 0)} episodes`}
                  </button>
                ) : null}
              </div>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              {recentUploads.length > 0
                ? "Nothing in this filter right now."
                : "No new episodes right now. Try another source in Settings."}
            </p>
          )}
        </section>

        {topThisSeason == null || topThisSeason.length > 0 ? (
          <section className="flex flex-col gap-4" aria-label="Top 10 this season">
            <SectionHeader
              title="Top 10 this season"
              action={{ label: "Schedule", to: "/schedule" }}
            />
            {topThisSeason == null ? (
              <div
                className="grid grid-cols-2 gap-x-6 gap-y-8 sm:grid-cols-3 lg:grid-cols-5"
                aria-busy="true"
              >
                {Array.from({ length: 10 }, (_, i) => (
                  <Skeleton
                    key={i}
                    className="ml-[3.75rem] aspect-[2/3] rounded-xl xl:ml-[4.25rem]"
                  />
                ))}
              </div>
            ) : (
              // Fixed grid: 5 across x 2 rows on wide screens, so the whole chart is visible.
              <ol className="grid grid-cols-2 gap-x-6 gap-y-8 sm:grid-cols-3 lg:grid-cols-5">
                {topThisSeason.map((show, i) => (
                  <li key={show.id} className="min-w-0">
                    <TopRankCard
                      show={show}
                      rank={i + 1}
                      opening={openingTopId === show.id}
                      onOpen={() => void openTop(show)}
                    />
                  </li>
                ))}
              </ol>
            )}
          </section>
        ) : null}
      </div>
    </div>
  );
}
