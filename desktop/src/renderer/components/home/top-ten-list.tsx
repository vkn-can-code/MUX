import React from "react";

import { FallbackImage } from "@/renderer/components/fallback-image";
import { Skeleton } from "@/renderer/components/ui/skeleton";
import { useRevealOnce } from "@/renderer/hooks/use-reveal-once";
import { useTitleLanguage } from "@/renderer/lib/title-preferences";
import { cn } from "@/renderer/lib/utils";
import type { AniListShowDetails } from "@/shared/types";
import { type TitleLanguage, pickTitle } from "@/shared/utils/title";

export function showTitle(show: AniListShowDetails, language: TitleLanguage): string {
  return pickTitle(show.title, language, "Untitled");
}

/**
 * The season's Top 10 as a compact ranked list for the Home rail. The outlined
 * numerals keep the chart look of the old grid; the rank takes the show's key
 * color on hover.
 */
export function TopTenList({
  shows,
  openingId,
  onOpen,
}: {
  shows: AniListShowDetails[] | null;
  openingId: number | null;
  onOpen: (show: AniListShowDetails) => void;
}) {
  const language = useTitleLanguage();
  const { ref, reveal, inView } = useRevealOnce<HTMLOListElement>(shows != null);
  if (shows == null) {
    return (
      <div className="flex flex-col gap-2 p-3" aria-busy="true" aria-label="Loading">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-16 rounded-lg" />
        ))}
      </div>
    );
  }
  return (
    <ol
      ref={ref}
      data-reveal={reveal}
      data-inview={inView}
      aria-label="Top 10 this season"
      className="flex flex-col px-2 py-2"
    >
      {shows.map((show, i) => {
        const title = showTitle(show, language);
        const score = show.averageScore ? (show.averageScore / 10).toFixed(1) : null;
        const opening = openingId === show.id;
        return (
          <li key={show.id} className="oa-top-row" style={{ ["--i" as string]: i }}>
            <button
              type="button"
              onClick={() => onOpen(show)}
              disabled={opening}
              aria-label={`Number ${i + 1}: ${title}`}
              style={{ ["--rank-tint" as string]: show.coverImage?.color ?? "hsl(var(--primary))" }}
              className="oa-tint-row oa-spot group relative flex w-full items-center gap-3 overflow-hidden rounded-lg py-1.5 pr-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-wait"
            >
              {/* The numeral, plus a copy in the show's color that the spotlight lights. */}
              <span
                aria-hidden
                className={cn(
                  "oa-rank relative w-10 shrink-0 select-none text-right text-[2.6rem] font-black leading-none tracking-tighter",
                  i + 1 >= 10 && "tracking-[-0.12em]"
                )}
              >
                <span className="text-transparent transition-[-webkit-text-stroke-color] duration-200 [-webkit-text-stroke:1.5px_hsl(var(--foreground)/0.35)] group-hover:[-webkit-text-stroke-color:var(--rank-tint)]">
                  {i + 1}
                </span>
                <span className="oa-rank-glow absolute inset-0 [-webkit-text-stroke:1.5px_var(--rank-tint)]">
                  {i + 1}
                </span>
              </span>
              <span className="oa-nudge oa-poster relative h-14 w-10 shrink-0 overflow-hidden rounded-md bg-muted ring-1 ring-border">
                <FallbackImage
                  sources={[show.coverImage?.large, show.coverImage?.extraLarge]}
                  loading="lazy"
                  className="h-full w-full object-cover"
                />
              </span>
              <span className="oa-nudge oa-top-text flex min-w-0 flex-1 flex-col">
                <span className="line-clamp-2 text-sm font-medium leading-snug group-hover:text-primary">
                  {title}
                </span>
                <span className="truncate text-xs text-muted-foreground">
                  {opening
                    ? "Opening..."
                    : [score ? `${score} rating` : null, show.genres?.[0]]
                        .filter(Boolean)
                        .join(", ") || " "}
                </span>
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}
