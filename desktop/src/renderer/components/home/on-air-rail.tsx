import React, { forwardRef, useEffect, useLayoutEffect, useRef, useState } from "react";

import { FallbackImage } from "@/renderer/components/fallback-image";
import { Skeleton } from "@/renderer/components/ui/skeleton";
import { useRevealOnce } from "@/renderer/hooks/use-reveal-once";
import { anilistCoverUrl, anilistMediaTitle } from "@/renderer/lib/anilist-helpers";
import { useTitleLanguage } from "@/renderer/lib/title-preferences";
import { cn } from "@/renderer/lib/utils";
import type { AniListAiringScheduleItem } from "@/shared/types";

function formatTime(ms: number): string {
  return new Date(ms).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

/** Re-renders every minute so the "now" line and countdowns move. */
function useMinuteClock(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}

/**
 * Today's broadcasts as a timeline in airing order, with a "now" line between
 * what has aired and what's next. The list opens scrolled to that line.
 */
export function OnAirTimeline({
  items,
  openingId,
  onOpen,
}: {
  items: AniListAiringScheduleItem[] | null;
  openingId: number | null;
  onOpen: (item: AniListAiringScheduleItem) => void;
}) {
  const now = useMinuteClock();
  const { ref: scrollRef, reveal, inView } = useRevealOnce<HTMLOListElement>(items != null);
  const nowRef = useRef<HTMLLIElement>(null);

  // Open scrolled so the last aired show sits just above the "now" line.
  useLayoutEffect(() => {
    const list = scrollRef.current;
    const marker = nowRef.current;
    if (!list || !marker) return;
    // The list is the marker's offsetParent (position: relative).
    list.scrollTop = Math.max(0, marker.offsetTop - 76);
    // Only when the list loads, not on every minute tick.
  }, [items]);

  if (items == null) {
    return (
      <div className="flex flex-col gap-3 p-3" aria-busy="true" aria-label="Loading">
        {Array.from({ length: 5 }, (_, i) => (
          <Skeleton key={i} className="h-14 rounded-lg" />
        ))}
      </div>
    );
  }
  if (items.length === 0) {
    return <p className="p-4 text-sm text-muted-foreground">Nothing airing today.</p>;
  }

  const sorted = [...items].sort((a, b) => a.airingAt - b.airingAt);
  const firstUpcoming = sorted.findIndex((i) => i.airingAt * 1000 > now);
  const markerAt = firstUpcoming === -1 ? sorted.length : firstUpcoming;

  const rows: React.ReactNode[] = [];
  sorted.forEach((item, index) => {
    if (index === markerAt) rows.push(<NowLine key="now" ref={nowRef} now={now} />);
    rows.push(
      <OnAirRow
        key={item.id}
        // Stagger outward from the now line, where the list opens scrolled.
        index={Math.abs(index - markerAt)}
        isNext={index === markerAt}
        item={item}
        now={now}
        opening={openingId === item.id}
        onOpen={() => onOpen(item)}
      />
    );
  });
  if (markerAt === sorted.length) rows.push(<NowLine key="now" ref={nowRef} now={now} />);

  return (
    <ol
      ref={scrollRef}
      data-reveal={reveal}
      data-inview={inView}
      aria-label="Airing today"
      className="oa-fade-y relative max-h-[26rem] overflow-y-auto overscroll-contain px-2 py-2"
    >
      {rows}
    </ol>
  );
}

const NowLine = forwardRef<HTMLLIElement, { now: number }>(function NowLine({ now }, ref) {
  return (
    <li
      ref={ref}
      aria-label={`Now, ${formatTime(now)}`}
      className="flex items-center gap-2 py-1.5 pl-1"
    >
      <span className="w-14 shrink-0 text-right text-[11px] font-semibold tabular-nums text-primary">
        {formatTime(now)}
      </span>
      <span aria-hidden className="relative h-px flex-1 bg-primary/70">
        <span className="oa-now-dot absolute -left-1 -top-[3px] h-[7px] w-[7px] rounded-full bg-primary" />
      </span>
    </li>
  );
});

function OnAirRow({
  index,
  isNext,
  item,
  now,
  opening,
  onOpen,
}: {
  index: number;
  /** The next show to air: gets the looping "up next" sweep. */
  isNext: boolean;
  item: AniListAiringScheduleItem;
  now: number;
  opening: boolean;
  onOpen: () => void;
}) {
  const at = item.airingAt * 1000;
  const aired = at <= now;
  const minutesAway = Math.round((at - now) / 60_000);
  const language = useTitleLanguage();
  const title = anilistMediaTitle(item.media, language);
  const tint = item.media.coverImage?.color ?? null;
  return (
    <li className={cn("oa-air-row", isNext && "oa-air-next")} style={{ ["--i" as string]: index }}>
      <button
        type="button"
        onClick={onOpen}
        disabled={opening}
        style={tint ? { ["--rank-tint" as string]: tint } : undefined}
        className={cn(
          "oa-tint-row group relative flex w-full items-center gap-2 overflow-hidden rounded-lg py-1.5 pr-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-wait",
          aired && "text-muted-foreground"
        )}
      >
        <span className="oa-air-time w-14 shrink-0 pt-0.5 text-right text-xs tabular-nums">
          {formatTime(at)}
        </span>
        <span
          className={cn(
            "oa-nudge h-12 w-9 shrink-0 overflow-hidden rounded-md bg-muted",
            aired &&
              "opacity-60 grayscale-[0.4] transition-[opacity,filter] group-hover:opacity-100 group-hover:grayscale-0"
          )}
        >
          <FallbackImage
            sources={[anilistCoverUrl(item.media), item.media.coverImage?.large]}
            loading="lazy"
            className="h-full w-full object-cover"
          />
        </span>
        <span className="oa-nudge flex min-w-0 flex-1 flex-col">
          <span
            className={cn(
              "line-clamp-1 text-sm font-medium group-hover:text-primary",
              !aired && "text-foreground"
            )}
          >
            {title}
          </span>
          <span className="text-xs text-muted-foreground">
            {opening
              ? "Opening..."
              : !aired && minutesAway <= 90
                ? `Episode ${item.episode} in ${minutesAway < 1 ? "under a minute" : `${minutesAway} min`}`
                : `Episode ${item.episode}`}
          </span>
        </span>
      </button>
    </li>
  );
}
