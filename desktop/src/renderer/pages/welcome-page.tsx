import { ArrowRight, Play, X } from "lucide-react";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";

import { FallbackImage } from "@/renderer/components/fallback-image";
import { HomeHeroCarousel } from "@/renderer/components/home-hero-carousel";
import { BecauseYouWatched } from "@/renderer/components/home/because-you-watched";
import { OnAirTimeline } from "@/renderer/components/home/on-air-rail";
import { TopTenList } from "@/renderer/components/home/top-ten-list";
import { HorizontalCarousel } from "@/renderer/components/horizontal-carousel";
import { PinnedIssuesBanner } from "@/renderer/components/pinned-issues-banner";
import { Skeleton } from "@/renderer/components/ui/skeleton";
import { aheadOnAniList, useAniListProgress } from "@/renderer/hooks/use-anilist-progress";
import { usePinnedGithubIssues } from "@/renderer/hooks/use-pinned-github-issues";
import { useResumeHistoryEntry } from "@/renderer/hooks/use-resume-history-entry";
import { useWelcomeRecentlyUploaded } from "@/renderer/hooks/use-welcome-recent-uploads";
import { useWelcomeRecentlyWatched } from "@/renderer/hooks/use-welcome-recently-watched";
import {
  resolveProviderForAniListMedia,
  showPathForResolved,
} from "@/renderer/lib/anilist-helpers";
import { watchedRatio } from "@/renderer/lib/player-preferences";
import { useTitleLanguage } from "@/renderer/lib/title-preferences";
import { cn } from "@/renderer/lib/utils";
import type {
  AniListAiringScheduleItem,
  AniListShowDetails,
  Episode,
  HistoryEntry,
} from "@/shared/types";
import { type TitleLanguage, pickTitle } from "@/shared/utils/title";

const RECENT_PAGE_SIZE = 18;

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

/** Smaller header for the side rail panels. */
function RailHeader({
  title,
  action,
  live = false,
}: {
  title: string;
  action?: { label: string; to: string };
  /** Shows a small on-air equalizer next to the title. */
  live?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-border/70 px-4 pb-3 pt-4">
      <h2 className="flex items-center gap-2 text-base font-semibold tracking-tight">
        {live ? (
          <span aria-hidden className="oa-eq">
            <span />
            <span />
            <span />
            <span />
          </span>
        ) : null}
        {title}
      </h2>
      {action ? (
        <Link
          to={action.to}
          className="text-xs text-muted-foreground transition-colors hover:text-foreground"
        >
          {action.label}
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

function episodeTitle(entry: HistoryEntry, language: TitleLanguage): string {
  return pickTitle(entry.episode.title, language, "Untitled");
}

/**
 * Continue-watching card: the art carries everything (title, episode, time left,
 * progress), so the row reads at a glance. Remove and play appear on hover.
 */
function ContinueCard({
  entry,
  aheadEpisode = null,
  onResume,
  onRemove,
}: {
  entry: HistoryEntry;
  /** Next episode per AniList, when another device got further than this one. */
  aheadEpisode?: number | null;
  onResume: () => void;
  onRemove: () => void;
}) {
  const ratio =
    entry.totalDurationMs > 0 ? Math.min(1, entry.currentDurationMs / entry.totalDurationMs) : 0;
  const minutesLeft = Math.max(
    0,
    Math.round((entry.totalDurationMs - entry.currentDurationMs) / 60000)
  );
  const finishedHere = ratio >= watchedRatio();
  const finished = aheadEpisode != null || finishedHere;
  // Only credit AniList when it knows more than this computer does.
  const fromElsewhere =
    aheadEpisode != null && (aheadEpisode - 1 > entry.episode.index || !finishedHere);
  const status =
    aheadEpisode != null
      ? `Up next: Episode ${aheadEpisode}${fromElsewhere ? " (from AniList)" : ""}`
      : entry.totalDurationMs <= 0
        ? "Not started"
        : finished
          ? `Up next: Episode ${entry.episode.index + 1}`
          : minutesLeft <= 1
            ? "Almost done"
            : `${minutesLeft} min left`;
  const language = useTitleLanguage();
  const title = episodeTitle(entry, language);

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
            <span className="tabular-nums">
              Episode {aheadEpisode != null ? aheadEpisode - 1 : entry.episode.index}
            </span>
            <span aria-hidden className="h-0.5 w-0.5 rounded-full bg-white/50" />
            <span className={cn(finished && "font-medium text-white")}>{status}</span>
          </span>
        </span>

        <span className="absolute inset-x-0 bottom-0 h-1.5 bg-white/15">
          <span
            className="block h-full rounded-r-full bg-white"
            style={{
              width: `${aheadEpisode != null ? 100 : Math.max(ratio > 0 ? 2 : 0, ratio * 100)}%`,
            }}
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

function episodeTitleOf(episode: Episode, language: TitleLanguage): string {
  return pickTitle(episode.title, language, "Untitled");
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
  const language = useTitleLanguage();
  const title = episodeTitleOf(episode, language);
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`Play ${title}, episode ${episode.index}${episode.mode === "dub" ? ", dub" : ""}`}
      className="oa-lead group relative isolate flex h-full min-h-[18rem] w-full overflow-hidden rounded-2xl text-left ring-1 ring-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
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

      <span className="oa-lead-body flex w-full items-end gap-5 p-5">
        <span className="oa-lead-poster relative aspect-[2/3] w-28 shrink-0 overflow-hidden rounded-xl bg-muted shadow-2xl shadow-black/50 ring-1 ring-white/10 xl:w-32">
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
            <span className="oa-lead-num bg-gradient-to-b from-foreground to-foreground/35 bg-clip-text text-[5.5rem] font-black leading-[0.85] tracking-tighter tabular-nums text-transparent">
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
  const language = useTitleLanguage();
  const title = episodeTitleOf(episode, language);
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

  return items;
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

export function WelcomePage() {
  const navigate = useNavigate();
  const { resumeHistoryEntry, disabledProviderDialog } = useResumeHistoryEntry();
  const aniListProgress = useAniListProgress();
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
      void navigate(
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
        void navigate("/schedule");
        return;
      }
      const path = showPathForResolved(item.media.id, resolved);
      // Aired episodes get the play popup; upcoming ones just open the show.
      const aired = item.airingAt * 1000 <= Date.now();
      void navigate(aired ? `${path}&ep=${item.episode}&mode=sub` : path);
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
      void navigate(resolved ? showPathForResolved(show.id, resolved) : `/show/${show.id}`);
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

      {/*
        Main column (what to watch) beside a rail of today's broadcasts and the
        season chart. On narrower windows the rail drops under the column.
      */}
      <div className="mx-auto grid w-full max-w-[1680px] gap-x-10 gap-y-12 px-8 pb-12 pt-2 md:px-12 min-[1180px]:grid-cols-[minmax(0,1fr)_20rem] min-[1500px]:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="oa-home-main flex min-w-0 flex-col gap-12">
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
                  {recentlyWatched.map((entry) => {
                    const ahead = aheadOnAniList(
                      entry.episode.index,
                      aniListProgress.get(Number(entry.episode.id))
                    );
                    return (
                      <ContinueCard
                        key={entry.id}
                        entry={entry}
                        aheadEpisode={ahead}
                        onResume={() =>
                          resumeHistoryEntry(
                            ahead != null
                              ? {
                                  ...entry,
                                  episode: { ...entry.episode, index: ahead },
                                  currentDurationMs: 0,
                                }
                              : entry,
                            { nextIfFinished: true }
                          )
                        }
                        onRemove={() => void removeShow(entry)}
                      />
                    );
                  })}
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
              <div className="oa-newep-grid grid gap-4" aria-busy="true">
                <Skeleton className="h-[17rem] rounded-2xl" />
                <div className="oa-newep-list grid gap-x-4 gap-y-1">
                  {Array.from({ length: BOARD_PREVIEW }, (_, i) => (
                    <Skeleton key={i} className="h-20 rounded-xl" />
                  ))}
                </div>
              </div>
            ) : visibleUploads.length > 0 ? (
              <div className="oa-newep-grid grid gap-4">
                {leadUpload ? (
                  <NewEpisodeLead
                    episode={leadUpload}
                    watching={watchingShowIds.has(leadUpload.providerId)}
                    onOpen={() => openRecentAnime(leadUpload)}
                  />
                ) : null}
                <div className="flex flex-col gap-1 rounded-2xl bg-card/40 p-2 ring-1 ring-border/60">
                  <ul className="oa-newep-list grid gap-x-2 gap-y-0.5">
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

          <BecauseYouWatched
            recentlyWatched={recentlyWatched}
            openingId={openingTopId}
            onOpen={(show) => void openTop(show)}
          />
        </div>

        <aside
          aria-label="Today and this season"
          className="grid min-w-0 content-start items-start gap-6 md:grid-cols-2 min-[1180px]:sticky min-[1180px]:top-4 min-[1180px]:grid-cols-1 min-[1180px]:self-start"
        >
          {airingToday == null || airingToday.length > 0 ? (
            <section aria-label="On air today" className="oa-rail-panel">
              <RailHeader
                title="On air today"
                live
                action={{ label: "Schedule", to: "/schedule" }}
              />
              <OnAirTimeline
                items={airingToday}
                openingId={openingAiringId}
                onOpen={(item) => void openAiring(item)}
              />
            </section>
          ) : null}
          {topThisSeason == null || topThisSeason.length > 0 ? (
            <section aria-label="Top 10 this season" className="oa-rail-panel">
              <RailHeader title="Top 10 this season" />
              <TopTenList
                shows={topThisSeason}
                openingId={openingTopId}
                onOpen={(show) => void openTop(show)}
              />
            </section>
          ) : null}
        </aside>
      </div>
    </div>
  );
}
