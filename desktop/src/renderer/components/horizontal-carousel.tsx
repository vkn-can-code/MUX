import { ChevronLeft, ChevronRight } from "lucide-react";
import React, { Children, useCallback, useEffect, useRef, useState } from "react";

import { ShowCard, type ShowCardItem } from "@/renderer/components/show-grid";

export type HorizontalCarouselItem = ShowCardItem;

/** Same as `ShowCard` from `@/renderer/components/show-grid`. */
export const HorizontalCarouselCard = ShowCard;

type HorizontalCarouselProps = {
  /** How many fully-visible items to page by when clicking arrows. */
  pageSize?: number;
} & (
  | {
      items: HorizontalCarouselItem[];
      children?: undefined;
    }
  | {
      items?: undefined;
      /** Custom row (e.g. `EpisodeCard` with `layout="carousel"`). Each item should set `data-carousel-item`. */
      children: React.ReactNode;
    }
);

export function HorizontalCarousel({ items, children, pageSize = 6 }: HorizontalCarouselProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const updateScrollState = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const maxScrollLeft = Math.max(0, el.scrollWidth - el.clientWidth);
    const left = el.scrollLeft;
    setCanScrollLeft(left > 0);
    setCanScrollRight(left < maxScrollLeft - 1);
  }, []);

  const scrollByPage = useCallback(
    (direction: "left" | "right") => {
      const el = scrollRef.current;
      if (!el) return;

      const items = el.querySelectorAll<HTMLElement>("[data-carousel-item]");
      if (items.length === 0) return;

      let step = items[0].getBoundingClientRect().width;
      if (items.length > 1) {
        const firstRect = items[0].getBoundingClientRect();
        const secondRect = items[1].getBoundingClientRect();
        const gap = secondRect.left - firstRect.right;
        if (!Number.isNaN(gap) && gap > 0) {
          step += gap;
        }
      }

      const amount = step * pageSize;
      el.scrollBy({ left: direction === "left" ? -amount : amount, behavior: "smooth" });
    },
    [pageSize]
  );

  const itemCount = items?.length ?? Children.count(children);

  useEffect(() => {
    updateScrollState();
    window.addEventListener("resize", updateScrollState);
    return () => window.removeEventListener("resize", updateScrollState);
  }, [updateScrollState, itemCount]);

  return (
    <div className="oa-shelf relative">
      <div className="relative w-full">
        <div
          ref={scrollRef}
          onScroll={updateScrollState}
          data-more-left={canScrollLeft}
          data-more-right={canScrollRight}
          className="oa-carousel flex gap-3 overflow-x-auto pb-2 scroll-smooth px-8 scrollbar-none -mx-8"
        >
          {items ? items.map((item) => <ShowCard key={item.id} item={item} />) : children}
        </div>

        {/* Always mounted so they fade in and out instead of popping. */}
        <button
          type="button"
          aria-label="Scroll left"
          aria-hidden={!canScrollLeft}
          tabIndex={canScrollLeft ? 0 : -1}
          data-shown={canScrollLeft}
          onClick={() => scrollByPage("left")}
          className="oa-shelf-arrow absolute left-2 top-[calc(50%)] -translate-y-1/2 z-10 inline-flex h-12 w-8 items-center justify-center rounded-md bg-background/80 border border-border shadow-sm backdrop-blur hover:bg-background"
        >
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
        </button>

        <button
          type="button"
          aria-label="Scroll right"
          aria-hidden={!canScrollRight}
          tabIndex={canScrollRight ? 0 : -1}
          data-shown={canScrollRight}
          onClick={() => scrollByPage("right")}
          className="oa-shelf-arrow absolute right-2 top-[calc(50%)] -translate-y-1/2 z-10 inline-flex h-12 w-8 items-center justify-center rounded-md bg-background/80 border border-border shadow-sm backdrop-blur hover:bg-background"
        >
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      {canScrollLeft || canScrollRight ? (
        <div
          aria-hidden
          className="oa-shelf-track mx-auto mt-1 h-[3px] w-24 overflow-hidden rounded-full bg-foreground/10"
        >
          <div className="oa-shelf-progress h-full w-full rounded-full bg-primary" />
        </div>
      ) : null}
    </div>
  );
}
