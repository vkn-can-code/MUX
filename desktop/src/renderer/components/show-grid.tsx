import { Flame, ImageOff, Play } from "lucide-react";
import React, { type ReactNode, useState } from "react";

import { cn } from "@/renderer/lib/utils";

import { Badge } from "./ui/badge";

export type ShowCardItem = {
  id: string;
  rating?: number;
  coverUrl: string | null;
  /** Typically the show title. */
  title: string;
  /** Optional badges overlaid on the cover (bottom), same pattern as show-details episode cards. */
  badges?: ReactNode;
  /** One line of details for the hover card, e.g. "12 episodes · Sub | Dub". */
  subtitle?: string;
  /** Synopsis for the hover card (plain text). */
  description?: string | null;
  /** Called when the item is clicked (e.g. navigate to watch page). */
  onClick: () => void;
};

export const SHOW_GRID_CLASS =
  "grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4";

export function ShowCard({
  item,
  layout = "carousel",
}: {
  item: ShowCardItem;
  layout?: "carousel" | "grid";
}) {
  const [failed, setFailed] = useState(false);

  const showFallback = failed || !item.coverUrl;

  return (
    <button
      type="button"
      className={cn(
        "group text-left focus-visible:outline-none",
        layout === "carousel" && "flex-shrink-0 w-36 sm:w-40",
        layout === "grid" && "w-full min-w-0"
      )}
      {...(layout === "carousel" ? { "data-carousel-item": true } : {})}
      onClick={item.onClick}
      onDragStart={(event) => event.preventDefault()}
    >
      <div className="relative w-full aspect-[2/3] rounded-2xl border-2 border-border transition-all p-[3px] box-border group-hover:border-primary/80 group-hover:shadow-[0_0_0_1px_rgba(129,140,248,0.7)] group-focus-visible:border-primary/80 group-focus-visible:shadow-[0_0_0_1px_rgba(129,140,248,0.7)]">
        <div className="relative h-full w-full rounded-xl overflow-hidden bg-muted">
          {showFallback ? (
            <div className="h-full w-full flex items-center justify-center bg-muted-foreground/5 text-muted-foreground/70">
              <ImageOff className="h-6 w-6" aria-hidden="true" />
            </div>
          ) : (
            <img
              src={item.coverUrl ?? undefined}
              alt=""
              loading="lazy"
              decoding="async"
              className="h-full w-full object-cover"
              draggable={false}
              onError={() => setFailed(true)}
            />
          )}
          {item.rating != null && (
            <div className="absolute top-0 left-0 z-[1] p-2.5">
              <Badge
                variant="glass"
                className="text-white flex items-center gap-1 align-middle text-xs"
              >
                <Flame className="h-[10px] w-[10px] shrink-0 fill-current text-red-500" />
                {item.rating}
              </Badge>
            </div>
          )}
          <div
            className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/35 to-transparent pointer-events-none"
            aria-hidden
          />
          <div className="absolute bottom-0 left-0 right-0 z-[1] flex flex-col flex-wrap gap-1 p-2.5 text-white transition-opacity duration-200 group-hover:opacity-0 group-hover:delay-300 group-focus-visible:opacity-0">
            {item.badges && <div className="flex flex-row flex-wrap gap-1">{item.badges}</div>}
            <p className="text-xs font-medium line-clamp-2 break-words">{item.title}</p>
          </div>
          {/*
            Hover card: after a short pause on the poster, details rise over it.
            The delay keeps it from flickering while the pointer sweeps across a row.
          */}
          <div
            aria-hidden
            className={cn(
              "absolute inset-0 z-[2] flex flex-col justify-end gap-2 bg-gradient-to-t from-black via-black/90 to-black/60 p-3 text-white",
              "pointer-events-none translate-y-3 opacity-0 transition-[opacity,transform] duration-300 ease-out",
              "group-hover:translate-y-0 group-hover:opacity-100 group-hover:delay-300",
              "group-focus-visible:translate-y-0 group-focus-visible:opacity-100",
              "motion-reduce:translate-y-0 motion-reduce:transition-opacity"
            )}
          >
            <p className="line-clamp-3 text-sm font-semibold leading-snug break-words">
              {item.title}
            </p>
            {item.subtitle || item.rating != null ? (
              <p className="flex flex-wrap items-center gap-x-2 text-[11px] text-white/70">
                {item.rating != null ? (
                  <span className="inline-flex items-center gap-0.5 text-white">
                    <Flame className="h-[10px] w-[10px] fill-current text-red-500" />
                    {item.rating}
                  </span>
                ) : null}
                {item.subtitle ? <span>{item.subtitle}</span> : null}
              </p>
            ) : null}
            {item.description ? (
              <p className="line-clamp-4 text-[11px] leading-relaxed text-white/75">
                {item.description}
              </p>
            ) : null}
            <span className="mt-1 inline-flex items-center gap-2 text-xs font-medium">
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-primary text-primary-foreground">
                <Play className="h-3.5 w-3.5 fill-current" />
              </span>
              View episodes
            </span>
          </div>
        </div>
      </div>
    </button>
  );
}

type ShowGridProps = {
  items: ShowCardItem[];
  className?: string;
};

export function ShowGrid({ items, className }: ShowGridProps) {
  return (
    <div className={cn(SHOW_GRID_CLASS, className)}>
      {items.map((item) => (
        <ShowCard key={item.id} layout="grid" item={item} />
      ))}
    </div>
  );
}
