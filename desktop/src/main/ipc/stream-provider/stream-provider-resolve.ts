import type { ResolveShowOnProviderInput, ResolvedProviderShow } from "@/shared/types";

import { StreamProviderName, streamProviders } from "./stream-providers/stream-provider";

/**
 * Find the same show on another stream provider, so playback can switch sources.
 * Matches by AniList id when the provider's search returns one (AllAnime does),
 * otherwise by normalized title.
 */

const cache = new Map<string, ResolvedProviderShow | null>();
/** Same lookup already running (e.g. a double click): share it instead of searching again. */
const inFlight = new Map<string, Promise<ResolvedProviderShow | null>>();

function normalizeTitle(title: string): string {
  return title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function cacheKey(provider: StreamProviderName, input: ResolveShowOnProviderInput): string {
  return `${provider}|${input.anilistMediaId ?? ""}|${input.titles.join("|")}`;
}

export function resolveShowOnProvider(
  provider: StreamProviderName,
  input: ResolveShowOnProviderInput
): Promise<ResolvedProviderShow | null> {
  const titles = (input?.titles ?? []).filter(
    (t): t is string => typeof t === "string" && t.trim().length > 0
  );
  const key = cacheKey(provider, { ...input, titles });
  const pending = inFlight.get(key);
  if (pending !== undefined) return pending;
  const run = resolveUncached(provider, input).finally(() => inFlight.delete(key));
  inFlight.set(key, run);
  return run;
}

async function resolveUncached(
  provider: StreamProviderName,
  input: ResolveShowOnProviderInput
): Promise<ResolvedProviderShow | null> {
  const titles = (input?.titles ?? []).filter(
    (t): t is string => typeof t === "string" && t.trim().length > 0
  );
  if (titles.length === 0) return null;

  const key = cacheKey(provider, { ...input, titles });
  if (cache.has(key)) return cache.get(key) ?? null;

  const wanted = new Set(titles.map(normalizeTitle));
  const anilistId = input.anilistMediaId != null ? String(input.anilistMediaId) : null;
  let fallback: ResolvedProviderShow | null = null;

  for (const query of titles) {
    let results;
    try {
      results = await streamProviders[provider].search(query);
    } catch {
      continue;
    }

    // Providers that return AniList ids (AllAnime) use a different `id` than
    // `providerId`. If none do, matching by id is impossible: stop at a title match.
    const providerHasAniListIds = results.some((r) => r.id !== r.providerId && /^\d+$/.test(r.id));
    for (const result of results) {
      const candidate: ResolvedProviderShow = {
        id: result.id,
        providerId: result.providerId,
        title: result.title.english ?? result.title.romanji ?? result.title.native ?? query,
      };
      // AllAnime returns the AniList id as `id`: an exact match.
      if (anilistId && result.id === anilistId) {
        cache.set(key, candidate);
        return candidate;
      }
      const names = [result.title.english, result.title.romanji, result.title.native]
        .filter((t): t is string => typeof t === "string" && t.length > 0)
        .map(normalizeTitle);
      if (!fallback && names.some((n) => wanted.has(n))) {
        fallback = candidate;
      }
    }
    // An exact title match is good enough when ids can't confirm anything better.
    if (fallback && (!anilistId || !providerHasAniListIds)) break;
  }

  cache.set(key, fallback);
  return fallback;
}
