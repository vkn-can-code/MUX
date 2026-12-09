import { forEachWithConcurrency } from "@/renderer/lib/for-each-with-concurrency";
import type { ShowSearchResult } from "@/shared/types";
import { resolveAniListMediaId } from "@/shared/utils/anilist-id";
import {
  type TitleInput,
  type TitleLanguage,
  canonicalShowTitle,
  pickTitle,
} from "@/shared/utils/title";

/** AniList title lookups are cached for the session (null = looked up, no title). */
const cache = new Map<number, TitleInput | null>();
const inflight = new Map<number, Promise<TitleInput | null>>();
const CONCURRENCY = 3;

/**
 * AniList media id for a search result, resolved the same way the title screen does
 * (`resolveAniListMediaId` in use-show-details): a provider-native id is never an AniList id.
 */
export function searchResultAniListId(
  show: Pick<ShowSearchResult, "id" | "providerId">
): number | null {
  const n = Number(show.id);
  if (!Number.isInteger(n) || n <= 0) return null;
  return show.id === show.providerId ? null : n;
}

/** Provider-details id lookups, keyed by `provider:providerId` (null = looked up, none found). */
const idCache = new Map<string, number | null>();
const idInflight = new Map<string, Promise<number | null>>();

export function idCacheKey(provider: string, providerId: string): string {
  return `${provider}:${providerId}`;
}

export function getCachedProviderAniListId(
  provider: string,
  providerId: string
): number | null | undefined {
  return idCache.get(idCacheKey(provider, providerId));
}

async function requestProviderId(provider: string, providerId: string): Promise<number | null> {
  const key = idCacheKey(provider, providerId);
  try {
    // Same call + resolver as the title screen (use-show-details).
    const details = await window.streamProvider.getShowDetails(providerId);
    const id = resolveAniListMediaId(undefined, providerId, details);
    idCache.set(key, id);
    return id;
  } catch {
    return null;
  } finally {
    idInflight.delete(key);
  }
}

/**
 * Find the AniList id for search results whose own `id` isn't one, using the provider's
 * getShowDetails like the title screen. Cached per provider+providerId, concurrency 3.
 */
export async function loadProviderAniListIds(
  provider: string,
  providerIds: readonly string[],
  onId: (providerId: string, id: number | null) => void,
  cancelled: () => boolean
): Promise<void> {
  await forEachWithConcurrency([...new Set(providerIds)], CONCURRENCY, async (providerId) => {
    if (cancelled()) return;
    const key = idCacheKey(provider, providerId);
    let id: number | null;
    if (idCache.has(key)) id = idCache.get(key) ?? null;
    else {
      let p = idInflight.get(key);
      if (p === undefined) {
        p = requestProviderId(provider, providerId);
        idInflight.set(key, p);
      }
      id = await p;
    }
    if (!cancelled()) onId(providerId, id);
  });
}

export function getCachedAniListTitle(mediaId: number): TitleInput | null | undefined {
  return cache.get(mediaId);
}

async function requestTitle(mediaId: number): Promise<TitleInput | null> {
  try {
    const details = await window.anilist.getShowDetails(mediaId);
    const title: TitleInput | null = details.title ?? null;
    cache.set(mediaId, title);
    return title;
  } catch {
    return null;
  } finally {
    inflight.delete(mediaId);
  }
}

function fetchTitle(mediaId: number): Promise<TitleInput | null> {
  const existing = inflight.get(mediaId);
  if (existing !== undefined) return existing;
  const promise = requestTitle(mediaId);
  inflight.set(mediaId, promise);
  return promise;
}

/** Fetch (cached, concurrency-limited) AniList titles for these ids; calls `onTitle` per id. */
export async function loadAniListTitles(
  ids: readonly number[],
  onTitle: (id: number, title: TitleInput | null) => void,
  cancelled: () => boolean
): Promise<void> {
  await forEachWithConcurrency([...new Set(ids)], CONCURRENCY, async (id) => {
    if (cancelled()) return;
    const title = cache.has(id) ? (cache.get(id) ?? null) : await fetchTitle(id);
    if (!cancelled()) onTitle(id, title);
  });
}

/**
 * Display title for a search result. With an AniList title this runs the exact same
 * canonicalShowTitle + pickTitle path as the title screen; otherwise it falls back
 * to the provider's own title.
 */
export function searchResultDisplayTitle(
  show: ShowSearchResult,
  aniListTitle: TitleInput | null | undefined,
  language: TitleLanguage
): string {
  const hasAniList = Boolean(aniListTitle && Object.values(aniListTitle).some(Boolean));
  if (hasAniList) {
    return pickTitle(
      canonicalShowTitle(aniListTitle, show.title.english),
      language,
      show.title.english ?? show.providerId
    );
  }
  return pickTitle(show.title, language, show.providerId);
}
