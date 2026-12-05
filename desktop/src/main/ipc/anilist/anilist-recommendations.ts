import { KIDS_HIDDEN_GENRES, isActiveKids } from "@/main/profile-store";
import type { AniListShowDetails } from "@/shared/types";

import { postAniListGraphql } from "./anilist-api";
import { fetchAniListMediaPage } from "./anilist-media-page";

/** Recommendations change slowly; one fetch per show per day is plenty. */
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_ITEMS = 16;
/** Below this many community picks, top up with highly rated shows in the same genres. */
const MIN_COMMUNITY_ITEMS = 8;

const RECOMMENDATIONS_QUERY = `
  query ($mediaId: Int) {
    Media(id: $mediaId, type: ANIME) {
      id
      genres
      recommendations(sort: [RATING_DESC], perPage: 25) {
        nodes {
          rating
          mediaRecommendation {
            id
            type
            format
            isAdult
            episodes
            seasonYear
            averageScore
            genres
            title { english romaji userPreferred }
            coverImage { extraLarge large color }
          }
        }
      }
    }
  }
`;

interface RecommendationsResponse {
  Media?: {
    id: number;
    genres?: string[] | null;
    recommendations?: {
      nodes?: Array<{
        rating?: number | null;
        mediaRecommendation?: AniListShowDetails | null;
      } | null> | null;
    } | null;
  } | null;
}

const cache = new Map<number, { fetchedAt: number; data: AniListShowDetails[] }>();

function usable(
  show: AniListShowDetails | null | undefined
): show is AniListShowDetails & { id: number } {
  return Boolean(show?.id) && show?.type !== "MANGA" && !show?.isAdult;
}

/**
 * Shows AniList users recommend for `mediaId` (best rated first), topped up with
 * well-rated shows sharing its main genres when there are only a few.
 */
async function fetchRecommendations(mediaId: number): Promise<AniListShowDetails[]> {
  if (!Number.isInteger(mediaId) || mediaId <= 0) throw new Error("Invalid AniList media id");
  const cached = cache.get(mediaId);
  if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) return cached.data;

  let data: RecommendationsResponse;
  try {
    data = await postAniListGraphql<RecommendationsResponse>(RECOMMENDATIONS_QUERY, { mediaId });
  } catch (err) {
    if (cached) return cached.data;
    throw err;
  }

  const seen = new Set<number>([mediaId]);
  const items: AniListShowDetails[] = [];
  for (const node of data.Media?.recommendations?.nodes ?? []) {
    const show = node?.mediaRecommendation;
    // A negative rating means users voted the pairing down.
    if (!usable(show) || (node?.rating ?? 0) < 0 || seen.has(show.id)) continue;
    seen.add(show.id);
    items.push(show);
    if (items.length >= MAX_ITEMS) break;
  }

  const genres = (data.Media?.genres ?? []).slice(0, 2);
  if (items.length < MIN_COMMUNITY_ITEMS && genres.length > 0) {
    try {
      const { media } = await fetchAniListMediaPage({
        page: 1,
        perPage: 20,
        type: "ANIME",
        genres,
        sort: ["SCORE_DESC", "POPULARITY_DESC"],
      });
      for (const show of media) {
        if (!usable(show) || seen.has(show.id)) continue;
        seen.add(show.id);
        items.push(show);
        if (items.length >= MAX_ITEMS) break;
      }
    } catch {
      // Community picks alone are still worth showing.
    }
  }

  cache.set(mediaId, { fetchedAt: Date.now(), data: items });
  return items;
}

/** Recommendations for the active profile (kids profiles: no Ecchi). */
export async function getAniListRecommendations(mediaId: number): Promise<AniListShowDetails[]> {
  const shows = await fetchRecommendations(mediaId);
  if (!isActiveKids()) return shows;
  return shows.filter((s) => !s.genres?.some((g) => KIDS_HIDDEN_GENRES.includes(g)));
}
