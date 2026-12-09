import {
  ArrowLeft,
  ArrowRight,
  CornerDownLeft,
  Download,
  History,
  Loader2,
  Search,
  X,
} from "lucide-react";
import React, { FormEvent, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";

import { BrandLockup } from "@/renderer/components/brand-mark";
import { FallbackImage } from "@/renderer/components/fallback-image";
import {
  resolveProviderForAniListMedia,
  showPathForResolved,
} from "@/renderer/lib/anilist-helpers";
import { useTitleLanguage } from "@/renderer/lib/title-preferences";
import { cn } from "@/renderer/lib/utils";
import type { AniListShowDetails } from "@/shared/types";
import { type TitleLanguage, pickTitle } from "@/shared/utils/title";

import { Button } from "./ui/button";

type HistoryState = {
  idx: number;
  length: number;
};

function readHistoryState(): HistoryState {
  const state = window.history.state as { idx?: number } | null;
  const idx = typeof state?.idx === "number" ? state.idx : 0;
  const length = window.history.length ?? 0;
  return { idx, length };
}

const isMac = navigator.platform.toLowerCase().includes("mac");

/** Back / forward, disabled at either end of the in-app history. */
export function TitlebarNav() {
  const location = useLocation();
  const navigate = useNavigate();
  const [historyState, setHistoryState] = useState<HistoryState>(() => readHistoryState());

  useEffect(() => {
    const handlePopState = () => setHistoryState(readHistoryState());
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  useEffect(() => {
    setHistoryState(readHistoryState());
  }, [location.key]);

  const canGoBack = historyState.idx > 0;
  const canGoForward = historyState.idx < historyState.length - 1;

  return (
    <div className="flex items-center gap-0.5 clickable">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-7 w-7 text-muted-foreground hover:text-foreground"
        onClick={() => canGoBack && void navigate(-1)}
        disabled={!canGoBack}
        aria-label="Go back"
      >
        <ArrowLeft className="h-4 w-4" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-7 w-7 text-muted-foreground hover:text-foreground"
        onClick={() => canGoForward && void navigate(1)}
        disabled={!canGoForward}
        aria-label="Go forward"
      >
        <ArrowRight className="h-4 w-4" />
      </Button>
    </div>
  );
}

const RECENT_KEY = "oa:recentSearches";
const MAX_RECENT = 6;
/** Session cache of suggestion results, so retyping a query costs nothing. */
const suggestionCache = new Map<string, AniListShowDetails[]>();

function readRecent(): string[] {
  try {
    const raw = window.localStorage.getItem(RECENT_KEY);
    const list: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function saveRecent(query: string): string[] {
  const next = [
    query,
    ...readRecent().filter((q) => q.toLowerCase() !== query.toLowerCase()),
  ].slice(0, MAX_RECENT);
  try {
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // per-session only
  }
  return next;
}

function showTitle(media: AniListShowDetails, language: TitleLanguage): string {
  return pickTitle(media.title, language, "Untitled");
}

function showMeta(media: AniListShowDetails): string {
  const status: Record<string, string> = {
    RELEASING: "Airing",
    FINISHED: "Finished",
    NOT_YET_RELEASED: "Upcoming",
  };
  const format = media.format
    ? media.format === "TV"
      ? "TV"
      : media.format.charAt(0) + media.format.slice(1).toLowerCase().replace(/_/g, " ")
    : null;
  return [
    media.seasonYear ?? media.startDate?.year,
    format,
    media.status ? status[media.status] : null,
  ]
    .filter(Boolean)
    .join(", ");
}

type SuggestionItem =
  | { kind: "show"; media: AniListShowDetails }
  | { kind: "recent"; query: string }
  | { kind: "all"; query: string };

/**
 * Search centered on the window, Spotlight-style, with live suggestions from
 * AniList (debounced, cached), recent searches, and full keyboard control.
 * ⌘K / Ctrl+K focuses it from anywhere. Hidden on the Search page (it has its own bar).
 */
export function TitlebarSearch() {
  const language = useTitleLanguage();
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [searchText, setSearchText] = useState(() => searchParams.get("q") ?? "");
  const [focused, setFocused] = useState(false);
  const [results, setResults] = useState<AniListShowDetails[]>([]);
  const [loading, setLoading] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [recent, setRecent] = useState<string[]>(readRecent);
  const [openingId, setOpeningId] = useState<number | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const requestRef = useRef(0);

  useEffect(() => {
    setSearchText(searchParams.get("q") ?? "");
  }, [location.key, searchParams]);

  // Leaving a page closes the dropdown.
  useEffect(() => {
    setFocused(false);
    inputRef.current?.blur();
  }, [location.pathname]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() === "k" && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Debounced suggestions (250ms after typing stops); offline skips the network.
  const query = searchText.trim();
  useEffect(() => {
    setActiveIndex(-1);
    if (query.length < 2 || !navigator.onLine) {
      setResults([]);
      setLoading(false);
      return;
    }
    const cached = suggestionCache.get(query.toLowerCase());
    if (cached) {
      setResults(cached);
      setLoading(false);
      return;
    }
    setLoading(true);
    const id = ++requestRef.current;
    const timer = setTimeout(() => {
      void window.anilist
        .search({ search: query, type: "ANIME", isAdult: false, sort: ["SEARCH_MATCH"] })
        .then((res) => {
          suggestionCache.set(query.toLowerCase(), res.media);
          if (id === requestRef.current) setResults(res.media);
        })
        .catch(() => {
          if (id === requestRef.current) setResults([]);
        })
        .finally(() => {
          if (id === requestRef.current) setLoading(false);
        });
    }, 250);
    return () => clearTimeout(timer);
  }, [query]);

  if (location.pathname === "/search") return null;

  const items: SuggestionItem[] =
    query.length === 0
      ? recent.map((q) => ({ kind: "recent", query: q }))
      : [
          ...results.map((media) => ({ kind: "show" as const, media })),
          { kind: "all" as const, query },
        ];
  const open = focused && items.length > 0;

  const goSearch = (q: string) => {
    if (q) setRecent(saveRecent(q));
    void navigate({ pathname: "/search", search: q ? `?q=${encodeURIComponent(q)}` : "" });
    inputRef.current?.blur();
  };

  const openShow = async (media: AniListShowDetails) => {
    if (!media.id) return;
    if (query) setRecent(saveRecent(query));
    setOpeningId(media.id);
    try {
      const resolved = await resolveProviderForAniListMedia({
        id: media.id,
        title: media.title,
        coverImage: media.coverImage,
      });
      if (resolved) {
        void navigate(showPathForResolved(media.id, resolved));
        inputRef.current?.blur();
      } else {
        goSearch(showTitle(media, language));
      }
    } finally {
      setOpeningId(null);
    }
  };

  const choose = (item: SuggestionItem) => {
    if (item.kind === "show") void openShow(item.media);
    else goSearch(item.query);
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const item = items[activeIndex];
    if (open && item) choose(item);
    else goSearch(query);
  };

  return (
    <form
      onSubmit={handleSubmit}
      role="search"
      className={cn(
        "clickable absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 transition-[width] duration-200 ease-out motion-reduce:transition-none",
        focused ? "w-[min(38rem,48vw)]" : "w-[min(32rem,40vw)]"
      )}
    >
      <label
        className={cn(
          "group relative flex h-8 items-center rounded-full border pl-3 pr-2 transition-colors",
          focused ? "border-primary/60 bg-muted" : "border-border/70 bg-muted/50 hover:bg-muted/80"
        )}
      >
        {loading ? (
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-muted-foreground" />
        ) : (
          <Search className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        )}
        <input
          ref={inputRef}
          type="text"
          value={searchText}
          onChange={(event) => setSearchText(event.target.value)}
          onFocus={() => setFocused(true)}
          // Delay so a click on a suggestion lands before the list closes.
          onBlur={() => setTimeout(() => setFocused(false), 120)}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown" && items.length) {
              event.preventDefault();
              setActiveIndex((i) => (i + 1) % items.length);
            } else if (event.key === "ArrowUp" && items.length) {
              event.preventDefault();
              setActiveIndex((i) => (i <= 0 ? items.length - 1 : i - 1));
            } else if (event.key === "Escape") {
              if (searchText) setSearchText("");
              else event.currentTarget.blur();
            }
          }}
          placeholder="Search anime"
          aria-label="Search anime"
          role="combobox"
          aria-expanded={open}
          aria-controls="titlebar-search-list"
          aria-activedescendant={activeIndex >= 0 ? `titlebar-search-${activeIndex}` : undefined}
          aria-autocomplete="list"
          className="h-full min-w-0 flex-1 bg-transparent px-2 text-xs outline-none placeholder:text-muted-foreground"
        />
        {searchText ? (
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              setSearchText("");
              inputRef.current?.focus();
            }}
            aria-label="Clear search"
            className="flex h-5 w-5 items-center justify-center rounded-full text-muted-foreground hover:bg-foreground/10 hover:text-foreground"
          >
            <X className="h-3 w-3" />
          </button>
        ) : (
          <kbd className="pointer-events-none rounded-md border border-border/80 px-1.5 py-0.5 text-[10px] text-muted-foreground transition-opacity group-focus-within:opacity-0">
            {isMac ? "⌘K" : "Ctrl K"}
          </kbd>
        )}
      </label>

      {open ? (
        <div
          id="titlebar-search-list"
          role="listbox"
          // mousedown default would blur the input before the click registers.
          onMouseDown={(e) => e.preventDefault()}
          className="absolute inset-x-0 top-full z-50 mt-2 overflow-hidden rounded-2xl border border-border bg-popover p-1.5 text-popover-foreground shadow-2xl shadow-black/50 animate-in fade-in-0 zoom-in-95 slide-in-from-top-1 duration-150 motion-reduce:animate-none"
        >
          {query.length === 0 ? (
            <p className="flex items-center justify-between px-2.5 pb-1 pt-1.5 text-[11px] text-muted-foreground">
              Recent searches
              <button
                type="button"
                onClick={() => {
                  setRecent([]);
                  try {
                    window.localStorage.removeItem(RECENT_KEY);
                  } catch {
                    // ignore
                  }
                }}
                className="rounded px-1 hover:text-foreground"
              >
                Clear
              </button>
            </p>
          ) : null}
          <ul className="flex flex-col">
            {items.map((item, i) => {
              const active = i === activeIndex;
              const rowClass = cn(
                "flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-colors",
                active ? "bg-accent" : "hover:bg-accent/60"
              );
              return (
                <li
                  key={item.kind === "show" ? `s-${item.media.id}` : `${item.kind}-${item.query}`}
                  id={`titlebar-search-${i}`}
                  role="option"
                  aria-selected={active}
                >
                  {item.kind === "show" ? (
                    <button
                      type="button"
                      onClick={() => choose(item)}
                      onMouseEnter={() => setActiveIndex(i)}
                      className={rowClass}
                    >
                      <span className="relative h-11 w-8 shrink-0 overflow-hidden rounded-md bg-muted">
                        <FallbackImage
                          sources={[item.media.coverImage?.large, item.media.coverImage?.medium]}
                          className="h-full w-full object-cover"
                        />
                        {openingId === item.media.id ? (
                          <span className="absolute inset-0 flex items-center justify-center bg-black/60">
                            <Loader2 className="h-3.5 w-3.5 animate-spin text-white" />
                          </span>
                        ) : null}
                      </span>
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate text-sm font-medium">
                          {showTitle(item.media, language)}
                        </span>
                        <span className="truncate text-xs text-muted-foreground">
                          {showMeta(item.media)}
                        </span>
                      </span>
                      {item.media.averageScore ? (
                        <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                          {(item.media.averageScore / 10).toFixed(1)}
                        </span>
                      ) : null}
                    </button>
                  ) : item.kind === "recent" ? (
                    <button
                      type="button"
                      onClick={() => choose(item)}
                      onMouseEnter={() => setActiveIndex(i)}
                      className={rowClass}
                    >
                      <History className="h-4 w-4 shrink-0 text-muted-foreground" />
                      <span className="truncate text-sm">{item.query}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => choose(item)}
                      onMouseEnter={() => setActiveIndex(i)}
                      className={cn(
                        rowClass,
                        results.length > 0 && "mt-1 border-t border-border/60 rounded-t-none"
                      )}
                    >
                      <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
                      <span className="min-w-0 flex-1 truncate text-sm">
                        Search all results for{" "}
                        <span className="font-medium">&ldquo;{item.query}&rdquo;</span>
                      </span>
                      <CornerDownLeft className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          {query.length >= 2 && !loading && results.length === 0 && navigator.onLine ? (
            <p className="px-2.5 pb-1.5 pt-1 text-xs text-muted-foreground">
              No quick matches. Press Enter to search your source.
            </p>
          ) : null}
        </div>
      ) : null}
    </form>
  );
}

/** Live chip while downloads run; links to the Downloads page. Hidden when idle. */
export function TitlebarDownloads() {
  const [active, setActive] = useState<ReadonlyMap<string, number>>(() => new Map());

  useEffect(() => {
    let cancelled = false;
    const isActive = (status: string) => status === "downloading" || status === "queued";
    void window.download
      .getDownloads()
      .then((all) => {
        if (cancelled) return;
        setActive(
          new Map(all.filter((d) => isActive(d.status)).map((d) => [d.id, d.progressPercent ?? 0]))
        );
      })
      .catch(() => {
        // chip is optional
      });
    const unsubscribe = window.download.onProgress((item) => {
      setActive((prev) => {
        const next = new Map(prev);
        if (isActive(item.status)) next.set(item.id, item.progressPercent ?? 0);
        else next.delete(item.id);
        return next;
      });
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  if (active.size === 0) return null;
  const values = [...active.values()];
  const average = Math.round(values.reduce((a, b) => a + b, 0) / values.length);

  return (
    <Link
      to="/downloads"
      title={`${active.size} downloading, ${average}% overall`}
      className="clickable relative flex h-7 items-center gap-1.5 overflow-hidden rounded-full border border-border/70 px-2.5 text-xs text-muted-foreground transition-colors hover:text-foreground animate-in fade-in-0 zoom-in-95 motion-reduce:animate-none"
    >
      <span
        aria-hidden
        className="absolute inset-y-0 left-0 bg-primary/15 transition-[width] duration-500"
        style={{ width: `${average}%` }}
      />
      <Download className="relative h-3.5 w-3.5 animate-pulse motion-reduce:animate-none" />
      <span className="relative tabular-nums">
        {active.size > 1 ? `${active.size} · ` : ""}
        {average}%
      </span>
    </Link>
  );
}

/** MUX lockup (mark + wordmark) shared by both platform titlebars; goes Home. */
export function TitlebarBrand({ className }: { className?: string }) {
  const navigate = useNavigate();
  return (
    <button
      type="button"
      onClick={() => void navigate("/")}
      className={cn(
        "clickable flex items-center rounded-md px-1.5 py-1 transition-opacity hover:opacity-80",
        className
      )}
      aria-label="MUX home"
    >
      <BrandLockup />
    </button>
  );
}
