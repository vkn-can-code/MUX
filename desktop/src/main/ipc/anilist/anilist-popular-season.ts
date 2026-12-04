import type { AniListShowDetails } from "@/shared/types";

import { fetchAniListMediaPage } from "./anilist-media-page";

const SEASON_CACHE_TTL_MS = 60 * 60 * 1000;

type SeasonCacheEntry = {
  seasonKey: string;
  fetchedAt: number;
  data: AniListShowDetails[];
};

type SeasonListKind = "popular" | "trending";

const seasonCache = new Map<SeasonListKind, SeasonCacheEntry>();

/**
 * The anime season airing now, as AniList defines it: by calendar quarter
 * (Winter = Jan–Mar, Spring = Apr–Jun, Summer = Jul–Sep, Fall = Oct–Dec).
 * December is Fall of the same year, not next year's Winter.
 */
export function getCurrentAnimeSeason(date = new Date()): { season: string; seasonYear: number } {
  const seasons = ["WINTER", "SPRING", "SUMMER", "FALL"];
  return { season: seasons[Math.floor(date.getMonth() / 3)], seasonYear: date.getFullYear() };
}

async function getSeasonList(kind: SeasonListKind): Promise<AniListShowDetails[]> {
  const { season, seasonYear } = getCurrentAnimeSeason();
  const seasonKey = `${season}-${seasonYear}`;
  const now = Date.now();
  const cached = seasonCache.get(kind);

  if (cached && cached.seasonKey === seasonKey && now - cached.fetchedAt < SEASON_CACHE_TTL_MS) {
    return cached.data;
  }

  let media: AniListShowDetails[];
  try {
    ({ media } = await fetchAniListMediaPage({
      page: 1,
      // Top 10 + hero slides need more than the 6-result default.
      perPage: 20,
      type: "ANIME",
      seasonYear,
      season,
      sort: kind === "trending" ? ["TRENDING_DESC", "POPULARITY_DESC"] : ["POPULARITY_DESC"],
    }));
  } catch (err) {
    // Serve the last good list (even if expired) rather than an empty home page.
    if (cached?.seasonKey === seasonKey) return cached.data;
    throw err;
  }

  seasonCache.set(kind, { seasonKey, fetchedAt: now, data: media });
  return media;
}

/** This season's most popular shows (the Top 10). */
export function getAniListPopularSeasonAnime(): Promise<AniListShowDetails[]> {
  return getSeasonList("popular");
}

/** What's hot this season right now; changes daily (the Home hero). */
export function getAniListTrendingSeasonAnime(): Promise<AniListShowDetails[]> {
  return getSeasonList("trending");
}
