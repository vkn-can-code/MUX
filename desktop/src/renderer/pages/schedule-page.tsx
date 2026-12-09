import { ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import React, { forwardRef, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

import { FallbackImage } from "@/renderer/components/fallback-image";
import { Button } from "@/renderer/components/ui/button";
import { Skeleton } from "@/renderer/components/ui/skeleton";
import { Switch } from "@/renderer/components/ui/switch";
import { useAniListStatus } from "@/renderer/hooks/use-anilist-status";
import {
  anilistCoverUrl,
  anilistMediaTitle,
  resolveProviderForAniListMedia,
  showPathForResolved,
} from "@/renderer/lib/anilist-helpers";
import { useTitleLanguage } from "@/renderer/lib/title-preferences";
import { cn } from "@/renderer/lib/utils";
import type { AniListAiringScheduleItem } from "@/shared/types";

const DAY_MS = 24 * 60 * 60 * 1000;
const WATCHING_ONLY_KEY = "oa:scheduleWatchingOnly";

/** Local midnight of the Monday that starts the week containing `date`, shifted by `offset` weeks. */
function weekStart(date: Date, offset: number): Date {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const sinceMonday = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - sinceMonday + offset * 7);
  return d;
}

function sameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function formatTime(date: Date): string {
  return date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

/** "in 2h 15m", "in 40m", or "aired" once the time has passed. */
function relativeAiring(airingMs: number, nowMs: number): string {
  const diffMin = Math.round((airingMs - nowMs) / 60000);
  if (diffMin <= 0) return "Aired";
  if (diffMin < 60) return `In ${diffMin}m`;
  const h = Math.floor(diffMin / 60);
  const m = diffMin % 60;
  if (h < 24) return m ? `In ${h}h ${m}m` : `In ${h}h`;
  return `In ${Math.round(h / 24)}d`;
}

function readWatchingOnly(): boolean {
  try {
    return window.localStorage.getItem(WATCHING_ONLY_KEY) === "1";
  } catch {
    return false;
  }
}

/** Ticks once a minute so countdowns and the "now" line stay current. */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now());
    }, 60 * 1000);
    return () => {
      clearInterval(timer);
    };
  }, []);
  return now;
}

/** AniList ids on the user's Watching list, or null when not connected. */
function useWatchingIds(connected: boolean): Set<number> | null {
  const [ids, setIds] = useState<Set<number> | null>(null);
  useEffect(() => {
    if (!connected) {
      setIds(null);
      return;
    }
    let cancelled = false;
    void (async () => {
      const next = new Set<number>();
      try {
        for (let page = 1; page <= 10; page++) {
          const result = await window.anilist.getMediaList("CURRENT", page);
          for (const entry of result.entries) next.add(entry.media.id);
          if (!result.pageInfo.hasNextPage) break;
        }
      } catch {
        // Keep whatever loaded; the filter still works on a partial list.
      }
      if (!cancelled) setIds(next);
    })();
    return () => {
      cancelled = true;
    };
  }, [connected]);
  return ids;
}

function ScheduleSkeleton() {
  return (
    <div className="flex flex-col gap-2" aria-busy="true" aria-label="Loading schedule">
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="flex items-center gap-4 rounded-xl p-2">
          <Skeleton className="h-4 w-14" />
          <Skeleton className="h-16 w-12 rounded-lg" />
          <div className="flex flex-1 flex-col gap-2">
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-3 w-24" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function SchedulePage() {
  const titleLanguage = useTitleLanguage();
  const navigate = useNavigate();
  const now = useNow();
  const { status: anilistStatus } = useAniListStatus();
  const watchingIds = useWatchingIds(anilistStatus.connected);

  const [weekOffset, setWeekOffset] = useState(0);
  const [selectedDay, setSelectedDay] = useState(() => (new Date().getDay() + 6) % 7);
  const [items, setItems] = useState<AniListAiringScheduleItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [watchingOnly, setWatchingOnly] = useState(readWatchingOnly);
  const [openingId, setOpeningId] = useState<number | null>(null);
  const nowLineRef = useRef<HTMLLIElement | null>(null);

  const start = useMemo(() => weekStart(new Date(), weekOffset), [weekOffset]);
  const days = useMemo(
    () => Array.from({ length: 7 }, (_, i) => new Date(start.getTime() + i * DAY_MS)),
    [start]
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const fromSec = Math.floor(start.getTime() / 1000);
      // Next Monday, computed by date so DST weeks stay correct.
      const end = new Date(start);
      end.setDate(end.getDate() + 7);
      setItems(await window.anilist.getAiringSchedule(fromSec, Math.floor(end.getTime() / 1000)));
    } catch (err) {
      setItems([]);
      setError(err instanceof Error ? err.message : "Couldn't load the schedule.");
    } finally {
      setLoading(false);
    }
  }, [start]);

  useEffect(() => {
    void load();
  }, [load]);

  const visibleItems = useMemo(
    () => (watchingOnly && watchingIds ? items.filter((i) => watchingIds.has(i.media.id)) : items),
    [items, watchingOnly, watchingIds]
  );

  const countsByDay = useMemo(() => {
    const counts = new Array<number>(7).fill(0);
    for (const item of visibleItems) {
      const d = new Date(item.airingAt * 1000);
      const index = days.findIndex((day) => sameDay(day, d));
      if (index !== -1) counts[index] += 1;
    }
    return counts;
  }, [visibleItems, days]);

  const dayItems = useMemo(() => {
    const day = days[selectedDay];
    return day ? visibleItems.filter((i) => sameDay(new Date(i.airingAt * 1000), day)) : [];
  }, [visibleItems, days, selectedDay]);

  const isTodaySelected = days[selectedDay] != null && sameDay(days[selectedDay], new Date(now));
  /** Index of the first upcoming episode; the "now" line sits just before it. */
  const nowIndex = isTodaySelected ? dayItems.findIndex((i) => i.airingAt * 1000 > now) : -1;

  // Bring the "now" line into view when opening today.
  useEffect(() => {
    if (!loading && isTodaySelected) {
      nowLineRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
    }
  }, [loading, isTodaySelected, selectedDay]);

  const openShow = async (item: AniListAiringScheduleItem) => {
    setOpeningId(item.id);
    try {
      const resolved = await resolveProviderForAniListMedia(item.media);
      // No stream source has it yet: still open its title page (from AniList).
      void navigate(
        resolved ? showPathForResolved(item.media.id, resolved) : `/show/${item.media.id}`
      );
    } catch {
      setError(`Couldn't open "${anilistMediaTitle(item.media, titleLanguage)}". Try again.`);
    } finally {
      setOpeningId(null);
    }
  };

  const weekLabel =
    weekOffset === 0
      ? "This week"
      : weekOffset === 1
        ? "Next week"
        : weekOffset === -1
          ? "Last week"
          : `${days[0]?.toLocaleDateString(undefined, { month: "short", day: "numeric" })} - ${days[6]?.toLocaleDateString(undefined, { month: "short", day: "numeric" })}`;

  return (
    <div className="mx-auto flex w-full max-w-[1100px] flex-col gap-6 p-6 md:p-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-4xl font-semibold tracking-tight">Schedule</h1>
          <p className="text-sm text-muted-foreground">
            New episodes airing in Japan, in your local time.
          </p>
        </div>
        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Previous week"
            onClick={() => setWeekOffset((w) => w - 1)}
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <button
            type="button"
            onClick={() => {
              setWeekOffset(0);
              setSelectedDay((new Date().getDay() + 6) % 7);
            }}
            className="min-w-[8rem] rounded-md px-2 py-1 text-center text-sm font-medium hover:bg-accent"
            title="Back to this week"
          >
            {weekLabel}
          </button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Next week"
            onClick={() => setWeekOffset((w) => w + 1)}
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      </div>

      <div role="tablist" aria-label="Day of the week" className="grid grid-cols-7 gap-1.5">
        {days.map((day, index) => {
          const isToday = sameDay(day, new Date(now));
          const selected = index === selectedDay;
          return (
            <button
              key={day.toISOString()}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => setSelectedDay(index)}
              className={cn(
                "relative flex flex-col items-center gap-0.5 rounded-xl border px-1 py-2.5 transition-colors",
                selected
                  ? "border-primary bg-primary/10 text-foreground"
                  : "border-border text-muted-foreground hover:border-primary/50 hover:text-foreground"
              )}
            >
              <span className="text-xs">
                {isToday ? "Today" : day.toLocaleDateString(undefined, { weekday: "short" })}
              </span>
              <span className="text-xl font-semibold tabular-nums">{day.getDate()}</span>
              <span className="text-[11px] tabular-nums text-muted-foreground">
                {loading ? " " : `${countsByDay[index]} ep`}
              </span>
            </button>
          );
        })}
      </div>

      {anilistStatus.connected ? (
        <label className="flex w-fit cursor-pointer items-center gap-3 text-sm">
          <Switch
            checked={watchingOnly}
            disabled={watchingIds == null}
            onCheckedChange={(checked) => {
              setWatchingOnly(checked);
              try {
                window.localStorage.setItem(WATCHING_ONLY_KEY, checked ? "1" : "0");
              } catch {
                // per-session only
              }
            }}
          />
          Only shows I&apos;m watching
        </label>
      ) : null}

      {error ? (
        <div className="flex items-center justify-between gap-4 rounded-xl border border-destructive/40 p-3 text-sm text-destructive">
          <span>{error}</span>
          <Button type="button" variant="outline" size="sm" onClick={() => void load()}>
            Retry
          </Button>
        </div>
      ) : null}

      {loading ? (
        <ScheduleSkeleton />
      ) : dayItems.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted-foreground">
          {watchingOnly
            ? "Nothing from your Watching list airs this day."
            : "No episodes air this day."}
        </p>
      ) : (
        <ol className="flex flex-col">
          {dayItems.map((item, index) => {
            const airingMs = item.airingAt * 1000;
            const aired = airingMs <= now;
            const cover = anilistCoverUrl(item.media);
            const total = item.media.episodes;
            return (
              <React.Fragment key={item.id}>
                {index === nowIndex ? <NowLine ref={nowLineRef} now={now} /> : null}
                <li>
                  <button
                    type="button"
                    onClick={() => void openShow(item)}
                    disabled={openingId != null}
                    className={cn(
                      "group flex w-full items-center gap-4 rounded-xl p-2 text-left transition-colors hover:bg-accent focus-visible:bg-accent focus-visible:outline-none disabled:cursor-wait",
                      aired && "opacity-60 hover:opacity-100"
                    )}
                  >
                    <span className="w-16 shrink-0 text-sm tabular-nums text-muted-foreground">
                      {formatTime(new Date(airingMs))}
                    </span>
                    <span className="relative h-16 w-12 shrink-0 overflow-hidden rounded-lg bg-muted">
                      <FallbackImage
                        sources={[cover, item.media.coverImage?.large]}
                        className="h-full w-full object-cover"
                      />
                      {openingId === item.id ? (
                        <span className="absolute inset-0 flex items-center justify-center bg-black/60">
                          <Loader2 className="h-4 w-4 animate-spin text-white" />
                        </span>
                      ) : null}
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="truncate font-medium group-hover:text-primary">
                        {anilistMediaTitle(item.media, titleLanguage)}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        Episode {item.episode}
                        {total ? ` of ${total}` : ""}
                        {item.episode === 1 ? " · Premiere" : ""}
                        {total && item.episode === total ? " · Finale" : ""}
                      </span>
                    </span>
                    <span
                      className={cn(
                        "shrink-0 text-xs tabular-nums",
                        aired ? "text-muted-foreground" : "font-medium text-primary"
                      )}
                    >
                      {relativeAiring(airingMs, now)}
                    </span>
                  </button>
                </li>
              </React.Fragment>
            );
          })}
          {/* Everything today has aired: the line goes at the end. */}
          {isTodaySelected && nowIndex === -1 ? <NowLine ref={nowLineRef} now={now} /> : null}
        </ol>
      )}
    </div>
  );
}

const NowLine = forwardRef<HTMLLIElement, { now: number }>(({ now }, ref) => (
  <li
    ref={ref}
    aria-label={`Now, ${formatTime(new Date(now))}`}
    className="flex items-center gap-3 py-1.5"
  >
    <span className="w-16 shrink-0 text-xs font-semibold tabular-nums text-primary">
      {formatTime(new Date(now))}
    </span>
    <span className="relative h-px flex-1 bg-primary">
      <span className="absolute -left-1 -top-[3px] size-[7px] rounded-full bg-primary" />
    </span>
  </li>
));
NowLine.displayName = "NowLine";
