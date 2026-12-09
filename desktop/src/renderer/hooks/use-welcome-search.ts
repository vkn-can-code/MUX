import { useCallback, useEffect, useMemo, useState } from "react";

import {
  getCachedAniListTitle,
  getCachedProviderAniListId,
  loadAniListTitles,
  loadProviderAniListIds,
  searchResultAniListId,
} from "@/renderer/lib/anilist-title-cache";
import type { SearchFilterValues } from "@/shared/search-filters";
import { ShowSearchResult } from "@/shared/types";
import type { TitleInput } from "@/shared/utils/title";

export type UseWelcomeSearchOptions = {
  /**
   * When true, an empty query calls `search("")`, which uses the provider default
   * (AllAnime returns latest uploads for an empty search object).
   */
  loadLatestWhenEmpty?: boolean;
  /** Provider browse filters; omitted keys / "any" are ignored by the provider. */
  filters?: SearchFilterValues;
};

export function useWelcomeSearch(debouncedQuery: string, options?: UseWelcomeSearchOptions) {
  const loadLatestWhenEmpty = options?.loadLatestWhenEmpty ?? false;
  const filters = options?.filters;
  const filtersSerialized = useMemo(() => JSON.stringify(filters ?? null), [filters]);
  const [results, setResults] = useState<ShowSearchResult[]>([]);
  const [loading, setLoading] = useState(() => loadLatestWhenEmpty && debouncedQuery.trim() === "");
  const [error, setError] = useState<string | null>(null);
  // AniList ids found via provider details, by providerId (null = none exists).
  const [resolvedIds, setResolvedIds] = useState<Record<string, number | null>>({});
  const [aniListTitles, setAniListTitles] = useState<Record<number, TitleInput | null>>({});

  useEffect(() => {
    const q = debouncedQuery.trim();
    if (!q && !loadLatestWhenEmpty) {
      setResults([]);
      setLoading(false);
      setError(null);
      return;
    }
    const parsedFilters =
      filtersSerialized === "null"
        ? undefined
        : (JSON.parse(filtersSerialized) as SearchFilterValues);
    let cancelled = false;
    setLoading(true);
    setError(null);
    window.streamProvider
      .search(q, parsedFilters)
      .then((list) => {
        if (!cancelled) setResults(list);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Search failed");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [debouncedQuery, loadLatestWhenEmpty, filtersSerialized]);

  // Step 1: results without an AniList id get one the way the title screen does (provider details).
  useEffect(() => {
    const pending = results.filter((r) => searchResultAniListId(r) == null);
    if (pending.length === 0) return;
    let cancelled = false;
    void (async () => {
      const provider = await window.streamProvider.getActiveProvider().catch(() => "");
      if (cancelled) return;
      const known: Record<string, number | null> = {};
      const missing: string[] = [];
      for (const r of pending) {
        const cached = getCachedProviderAniListId(provider, r.providerId);
        if (cached !== undefined) known[r.providerId] = cached;
        else missing.push(r.providerId);
      }
      if (Object.keys(known).length > 0) setResolvedIds((prev) => ({ ...prev, ...known }));
      await loadProviderAniListIds(
        provider,
        missing,
        (pid, id) => setResolvedIds((prev) => ({ ...prev, [pid]: id })),
        () => cancelled
      );
    })();
    return () => {
      cancelled = true;
    };
  }, [results]);

  const aniListIdFor = useCallback(
    (show: ShowSearchResult): number | null =>
      searchResultAniListId(show) ?? resolvedIds[show.providerId] ?? null,
    [resolvedIds]
  );

  // Step 2: enrich with AniList titles so Search shows the same title as the title screen.
  useEffect(() => {
    const ids = results.map(aniListIdFor).filter((id): id is number => id != null);
    const known: Record<number, TitleInput | null> = {};
    const missing: number[] = [];
    for (const id of ids) {
      const cached = getCachedAniListTitle(id);
      if (cached !== undefined) known[id] = cached;
      else missing.push(id);
    }
    if (Object.keys(known).length > 0) setAniListTitles((prev) => ({ ...prev, ...known }));
    if (missing.length === 0) return;
    let cancelled = false;
    void loadAniListTitles(
      missing,
      (id, title) => setAniListTitles((prev) => ({ ...prev, [id]: title })),
      () => cancelled
    );
    return () => {
      cancelled = true;
    };
  }, [results, aniListIdFor]);

  return { results, loading, error, aniListTitles, aniListIdFor };
}
