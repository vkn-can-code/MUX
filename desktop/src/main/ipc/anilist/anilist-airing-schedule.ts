import { KIDS_HIDDEN_GENRES, isActiveKids } from "@/main/profile-store";
import type { AniListAiringScheduleItem } from "@/shared/types";

import { postAniListGraphql } from "./anilist-api";

const AIRING_SCHEDULE_QUERY = `
  query ($page: Int, $from: Int, $to: Int) {
    Page(page: $page, perPage: 50) {
      pageInfo { hasNextPage }
      airingSchedules(airingAt_greater: $from, airingAt_lesser: $to, sort: TIME) {
        id
        airingAt
        episode
        media {
          id
          isAdult
          genres
          format
          title { english romaji native userPreferred }
          coverImage { large extraLarge color }
          bannerImage
          episodes
          averageScore
          season
          seasonYear
          status
        }
      }
    }
  }
`;

interface AiringSchedulePage {
  Page?: {
    pageInfo?: { hasNextPage?: boolean | null } | null;
    airingSchedules?: Array<
      | (Omit<AniListAiringScheduleItem, "media"> & {
          media?:
            | (AniListAiringScheduleItem["media"] & {
                isAdult?: boolean | null;
                genres?: string[] | null;
              })
            | null;
        })
      | null
    > | null;
  } | null;
}

/** A busy week is ~250 episodes; 8 pages of 50 covers it with room to spare. */
const MAX_PAGES = 8;
const CACHE_TTL_MS = 30 * 60 * 1000;
const cache = new Map<string, { fetchedAt: number; items: AniListAiringScheduleItem[] }>();

export async function getAniListAiringSchedule(
  fromSec: number,
  toSec: number
): Promise<AniListAiringScheduleItem[]> {
  if (!Number.isInteger(fromSec) || !Number.isInteger(toSec) || toSec <= fromSec) return [];
  // Cap the range at two weeks so a bad call can't page through months.
  const to = Math.min(toSec, fromSec + 14 * 24 * 60 * 60);
  // Kids profiles get their own filtered copy.
  const key = `${fromSec}-${to}${isActiveKids() ? "-kids" : ""}`;
  const cached = cache.get(key);
  if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) return cached.items;

  try {
    const items = await fetchSchedule(fromSec, to);
    cache.set(key, { fetchedAt: Date.now(), items });
    return items;
  } catch (err) {
    // Offline or rate limited: an older copy beats an empty calendar.
    if (cached) return cached.items;
    throw err;
  }
}

async function fetchSchedule(fromSec: number, to: number): Promise<AniListAiringScheduleItem[]> {
  const kids = isActiveKids();
  const items: AniListAiringScheduleItem[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const data = await postAniListGraphql<AiringSchedulePage>(AIRING_SCHEDULE_QUERY, {
      page,
      from: fromSec,
      to,
    });
    for (const row of data.Page?.airingSchedules ?? []) {
      if (!row?.media || row.media.isAdult) continue;
      if (kids && row.media.genres?.some((g) => KIDS_HIDDEN_GENRES.includes(g))) continue;
      const media: AniListAiringScheduleItem["media"] = { ...row.media };
      delete (media as { isAdult?: boolean | null }).isAdult;
      delete (media as { genres?: string[] | null }).genres;
      items.push({ id: row.id, airingAt: row.airingAt, episode: row.episode, media });
    }
    if (!data.Page?.pageInfo?.hasNextPage) break;
  }
  return items;
}
