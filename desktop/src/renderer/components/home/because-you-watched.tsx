import React, { useEffect, useMemo, useState } from "react";

import { FallbackImage } from "@/renderer/components/fallback-image";
import { showTitle } from "@/renderer/components/home/top-ten-list";
import { HorizontalCarousel } from "@/renderer/components/horizontal-carousel";
import { Skeleton } from "@/renderer/components/ui/skeleton";
import { useTitleLanguage } from "@/renderer/lib/title-preferences";
import { cn } from "@/renderer/lib/utils";
import type { AniListShowDetails, HistoryEntry } from "@/shared/types";
import { type TitleLanguage, pickTitle } from "@/shared/utils/title";

const MAX_SOURCES = 3;

interface RecommendationSource {
  id: number;
  title: string;
  cover: string | null;
}

/** Title without season or part markers, to group seasons of one show. */
function franchiseKey(title: string): string {
  return title
    .toLowerCase()
    .replace(/[:\-–]\s.*$/, "")
    .replace(/\b(season|part|cour)\s*\d+\b|\b\d+(st|nd|rd|th)\s+season\b|\b(ii|iii|iv)\b/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function sourceTitle(entry: HistoryEntry, language: TitleLanguage): string {
  return pickTitle(entry.episode.title, language, "this show");
}

/**
 * Recommendations from the shows watched most recently. One shelf at a time,
 * switched with the show chips, so several sources don't stack up as rows.
 */
export function BecauseYouWatched({
  recentlyWatched,
  openingId,
  onOpen,
}: {
  recentlyWatched: HistoryEntry[];
  openingId: number | null;
  onOpen: (show: AniListShowDetails) => void;
}) {
  const language = useTitleLanguage();
  const sources = useMemo<RecommendationSource[]>(() => {
    const out: RecommendationSource[] = [];
    for (const entry of recentlyWatched) {
      const id = Number(entry.episode.id);
      const title = sourceTitle(entry, language);
      // Seasons of one show ("X" and "X Season 2") count once: the most recent.
      const franchise = franchiseKey(title);
      if (
        !Number.isInteger(id) ||
        id <= 0 ||
        out.some((s) => s.id === id || franchiseKey(s.title) === franchise)
      )
        continue;
      out.push({ id, title, cover: entry.episode.thumbnail || null });
      if (out.length >= MAX_SOURCES) break;
    }
    return out;
  }, [recentlyWatched, language]);

  /** Every show in the recent history, so picks don't suggest what's already watched. */
  const watchedIds = useMemo(
    () => new Set(recentlyWatched.map((e) => Number(e.episode.id)).filter(Boolean)),
    [recentlyWatched]
  );

  const [activeId, setActiveId] = useState<number | null>(null);
  const active = sources.find((s) => s.id === activeId) ?? sources[0] ?? null;
  const [picks, setPicks] = useState<Record<number, AniListShowDetails[] | "error">>({});

  useEffect(() => {
    if (!active || picks[active.id]) return;
    let cancelled = false;
    window.anilist
      .getRecommendations(active.id)
      .then((list) => {
        if (!cancelled) setPicks((p) => ({ ...p, [active.id]: list }));
      })
      .catch(() => {
        if (!cancelled) setPicks((p) => ({ ...p, [active.id]: "error" }));
      });
    return () => {
      cancelled = true;
    };
  }, [active, picks]);

  if (!active) return null;
  const current = picks[active.id];
  const shows =
    current && current !== "error" ? current.filter((s) => s.id && !watchedIds.has(s.id)) : null;
  // Nothing worth showing for any source: leave the section out.
  if (sources.length === 1 && (current === "error" || shows?.length === 0)) return null;

  return (
    <section className="flex flex-col gap-4" aria-label="Because you watched">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <h2 className="text-xl font-semibold tracking-tight">Because you watched</h2>
        {sources.length > 1 ? (
          <div
            role="tablist"
            aria-label="Recommendations based on"
            className="flex flex-wrap gap-1.5"
          >
            {sources.map((source) => {
              const selected = source.id === active.id;
              return (
                <button
                  key={source.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setActiveId(source.id)}
                  className={cn(
                    "flex max-w-[15rem] items-center gap-2 rounded-full border py-1 pl-1 pr-3 text-sm transition-colors",
                    selected
                      ? "border-foreground bg-foreground text-background"
                      : "border-border text-muted-foreground hover:border-foreground/40 hover:text-foreground"
                  )}
                >
                  <span className="h-6 w-6 shrink-0 overflow-hidden rounded-full bg-muted">
                    {source.cover ? (
                      <FallbackImage
                        sources={[source.cover]}
                        className="h-full w-full object-cover"
                      />
                    ) : null}
                  </span>
                  <span className="truncate">{source.title}</span>
                </button>
              );
            })}
          </div>
        ) : (
          <span className="truncate text-xl font-semibold tracking-tight text-muted-foreground">
            {active.title}
          </span>
        )}
      </div>

      {shows == null && current !== "error" ? (
        <div className="flex gap-4 overflow-hidden" aria-busy="true" aria-label="Loading">
          {Array.from({ length: 7 }, (_, i) => (
            <Skeleton key={i} className="aspect-[2/3] w-40 shrink-0 rounded-xl" />
          ))}
        </div>
      ) : !shows || shows.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No recommendations for {active.title} yet. Try another show above.
        </p>
      ) : (
        // Keyed by source so switching shows starts the shelf at the beginning.
        <HorizontalCarousel key={active.id} pageSize={4}>
          {shows.map((show) => (
            <PosterCard
              key={show.id}
              show={show}
              opening={openingId === show.id}
              onOpen={() => onOpen(show)}
            />
          ))}
        </HorizontalCarousel>
      )}
    </section>
  );
}

function PosterCard({
  show,
  opening,
  onOpen,
}: {
  show: AniListShowDetails;
  opening: boolean;
  onOpen: () => void;
}) {
  const language = useTitleLanguage();
  const title = showTitle(show, language);
  const detail = [show.seasonYear, show.format === "TV" ? null : show.format?.replace(/_/g, " ")]
    .filter(Boolean)
    .join(", ");
  return (
    <button
      type="button"
      data-carousel-item
      onClick={onOpen}
      disabled={opening}
      className="group flex w-40 shrink-0 flex-col text-left focus-visible:outline-none disabled:cursor-wait 2xl:w-44"
    >
      <span className="relative block aspect-[2/3] overflow-hidden rounded-xl bg-muted ring-1 ring-border transition-[box-shadow] group-hover:ring-2 group-hover:ring-foreground/40 group-focus-visible:ring-2 group-focus-visible:ring-primary">
        <FallbackImage
          sources={[show.coverImage?.extraLarge, show.coverImage?.large]}
          loading="lazy"
          decoding="async"
          className="h-full w-full object-cover"
        />
        {show.averageScore ? (
          <span className="absolute right-2 top-2 rounded-md bg-black/70 px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-white">
            {(show.averageScore / 10).toFixed(1)}
          </span>
        ) : null}
        {opening ? (
          <span className="absolute inset-0 flex items-center justify-center bg-black/60 text-xs text-white">
            Opening...
          </span>
        ) : null}
      </span>
      <span className="mt-2 line-clamp-2 text-sm font-medium leading-snug group-hover:text-primary">
        {title}
      </span>
      {detail ? <span className="text-xs text-muted-foreground">{detail}</span> : null}
    </button>
  );
}
