import { ChevronLeft, ChevronRight, Loader2, Play, Search } from "lucide-react";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

import { FallbackImage } from "@/renderer/components/fallback-image";
import { Button } from "@/renderer/components/ui/button";
import { Skeleton } from "@/renderer/components/ui/skeleton";
import {
  resolveProviderForAniListMedia,
  showPathForResolved,
  stripAniListDescription,
} from "@/renderer/lib/anilist-helpers";
import { useTitleLanguage } from "@/renderer/lib/title-preferences";
import { cn } from "@/renderer/lib/utils";
import type { AniListShowDetails } from "@/shared/types";
import { type TitleLanguage, pickTitle } from "@/shared/utils/title";

const ROTATE_MS = 9000;
/** How many slides the hero cycles through (AniList returns ~50). */
const MAX_SLIDES = 8;
/** Fallback tint when a show has no AniList cover color. */
const DEFAULT_TINT = "#6366f1";

function displayTitle(show: AniListShowDetails, language: TitleLanguage): string {
  return pickTitle(show.title, language, "Untitled");
}

function coverUrl(show: AniListShowDetails): string | null {
  return show.coverImage?.extraLarge ?? show.coverImage?.large ?? null;
}

function heroImage(show: AniListShowDetails): string | null {
  return show.bannerImage ?? coverUrl(show);
}

function titleCase(value: string): string {
  return value.charAt(0) + value.slice(1).toLowerCase().replace(/_/g, " ");
}

/** "Fall 2026, 24 min, 8.5 rating" in sentence case (AniList sends upper-case enums). */
function metaLine(show: AniListShowDetails): string[] {
  const parts: string[] = [];
  if (show.season && show.seasonYear) parts.push(`${titleCase(show.season)} ${show.seasonYear}`);
  if (show.format && show.format !== "TV") parts.push(titleCase(show.format));
  if (show.duration) parts.push(`${show.duration} min`);
  if (show.averageScore) parts.push(`${(show.averageScore / 10).toFixed(1)} rating`);
  return parts;
}

function nextEpisodeLine(show: AniListShowDetails): string | null {
  const next = show.nextAiringEpisode;
  if (!next?.episode || !next.airingAt) return null;
  const hours = Math.round((next.airingAt * 1000 - Date.now()) / 3_600_000);
  if (hours < 0) return null;
  const when =
    hours < 1 ? "within the hour" : hours < 24 ? `in ${hours}h` : `in ${Math.round(hours / 24)}d`;
  return `Episode ${next.episode} airs ${when}`;
}

/** Popular shows with artwork first; the hero needs a banner or a cover to look right. */
function pickSlides(media: AniListShowDetails[]): AniListShowDetails[] {
  const withArt = media.filter((m) => m.bannerImage && !m.isAdult);
  const pool = withArt.length >= 3 ? withArt : media.filter((m) => heroImage(m));
  return pool.slice(0, MAX_SLIDES);
}

function HeroSlide({
  show,
  state,
  frozen = false,
}: {
  show: AniListShowDetails;
  state: "active" | "leaving" | "next";
  frozen?: boolean;
}) {
  const bg = heroImage(show);
  return (
    <div
      aria-hidden
      className={cn(
        "absolute inset-0",
        // The new slide opens as a circle from the Up next rail over the old one,
        // which stays put underneath until it's covered.
        state === "active" && "oa-hero-reveal z-10",
        state === "leaving" && "z-0",
        state === "next" && "z-0 opacity-0"
      )}
    >
      {bg ? (
        <img
          src={bg}
          alt=""
          draggable={false}
          // Only the active slide drifts; the next one just preloads.
          className={cn(
            "h-full w-full object-cover object-center",
            state === "active" && "oa-ken-burns motion-reduce:animate-none"
          )}
          style={
            state === "active"
              ? {
                  animationDuration: `${ROTATE_MS + 2000}ms`,
                  animationPlayState: frozen ? "paused" : "running",
                }
              : undefined
          }
          decoding="async"
        />
      ) : null}
    </div>
  );
}

/**
 * One slide's text. "enter" fades words up from a light blur, in sequence;
 * "exit" drifts the whole block up and out while the next slide comes in.
 */
function HeroSlideText({
  show,
  tint,
  mode,
}: {
  show: AniListShowDetails;
  tint: string;
  mode: "enter" | "exit";
}) {
  const language = useTitleLanguage();
  const title = displayTitle(show, language);
  const words = title.split(" ");
  const meta = metaLine(show);
  const airing = nextEpisodeLine(show);
  const description = stripAniListDescription(show.description);
  // Enter starts slightly after the exit begins, so the two overlap smoothly.
  const base = 140;
  const detailsDelay = base + words.length * 40 + 120;
  const d = (ms: number) => ({ ["--d" as string]: `${ms}ms` });

  return (
    <div
      aria-hidden={mode === "exit" || undefined}
      className={cn(
        "absolute inset-x-0 bottom-0 flex flex-col justify-end gap-4",
        mode === "exit" && "oa-slide-out pointer-events-none"
      )}
    >
      {airing ? (
        <span
          className={cn(
            "w-fit rounded-full px-3 py-1 text-xs font-medium text-white",
            mode === "enter" && "oa-reveal"
          )}
          style={{ backgroundColor: `${tint}cc`, ...d(base) }}
        >
          {airing}
        </span>
      ) : null}
      <h2
        aria-label={title}
        className="line-clamp-2 text-balance text-4xl font-bold leading-[1.1] tracking-tight text-foreground xl:text-6xl"
      >
        {words.map((word, i) => (
          <React.Fragment key={`${word}-${i}`}>
            <span
              aria-hidden
              className={mode === "enter" ? "oa-word-in" : undefined}
              style={d(base + i * 40)}
            >
              {word}
            </span>{" "}
          </React.Fragment>
        ))}
      </h2>
      {meta.length > 0 || show.genres?.length ? (
        <p
          className={cn("text-sm text-foreground/75", mode === "enter" && "oa-reveal")}
          style={d(detailsDelay)}
        >
          {meta.join(", ")}
          {show.genres?.length ? (
            <span className="text-foreground/55">
              {meta.length ? "  /  " : ""}
              {show.genres.slice(0, 3).join(", ")}
            </span>
          ) : null}
        </p>
      ) : null}
      {description ? (
        <p
          className={cn(
            "line-clamp-3 max-w-xl text-sm leading-relaxed text-foreground/70 md:text-[15px]",
            mode === "enter" && "oa-reveal"
          )}
          style={d(detailsDelay + 70)}
        >
          {description}
        </p>
      ) : null}
    </div>
  );
}

function HomeHeroSkeleton() {
  return (
    <div className="relative h-[460px] overflow-hidden" aria-busy="true" aria-label="Loading">
      <div className="absolute inset-0 bg-muted/40" aria-hidden />
      <div className="relative flex h-full flex-col justify-end gap-4 px-8 pb-16 md:px-12">
        <Skeleton className="h-12 w-3/5 max-w-xl bg-foreground/10" />
        <Skeleton className="h-4 w-64 bg-foreground/10" />
        <div className="space-y-2">
          <Skeleton className="h-4 w-full max-w-xl bg-foreground/10" />
          <Skeleton className="h-4 w-4/5 max-w-lg bg-foreground/10" />
        </div>
        <Skeleton className="h-10 w-40 rounded-full bg-foreground/10" />
      </div>
    </div>
  );
}

export function HomeHeroCarousel({ onTintChange }: { onTintChange?: (color: string) => void }) {
  const language = useTitleLanguage();
  const navigate = useNavigate();
  const [slides, setSlides] = useState<AniListShowDetails[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [previousIndex, setPreviousIndex] = useState<number | null>(null);
  /** Hovering or focusing the hero pauses rotation, so a slide can be read. */
  const [userPaused, setPaused] = useState(false);
  /** Scrolled out of view: stop all hero motion so the GPU idles. */
  const [offscreen, setOffscreen] = useState(false);
  const paused = userPaused || offscreen;
  const sectionRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const el = sectionRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => setOffscreen(!entry?.isIntersecting), {
      threshold: 0.05,
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [loading]);
  const [opening, setOpening] = useState(false);
  const slideStartRef = useRef(Date.now());
  /** Slide whose text is animating out (kept for ~0.45s after a change). */
  const [exitingIndex, setExitingIndex] = useState<number | null>(null);
  const lastActiveRef = useRef<number | null>(null);
  const pausedAtRef = useRef<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    void window.anilist
      .getTrendingSeason()
      .then((media) => {
        if (!cancelled) setSlides(pickSlides(media));
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : "Couldn't load seasonal picks.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const goTo = useCallback(
    (next: number) => {
      if (slides.length === 0) return;
      const wrapped = (next + slides.length) % slides.length;
      setActiveIndex((current) => {
        if (current !== wrapped) setPreviousIndex(current);
        return wrapped;
      });
      slideStartRef.current = Date.now();
      if (pausedAtRef.current != null) pausedAtRef.current = Date.now();
    },
    [slides.length]
  );

  // Resume from where the slide paused rather than restarting it.
  useEffect(() => {
    if (paused) {
      pausedAtRef.current = Date.now();
    } else if (pausedAtRef.current != null) {
      slideStartRef.current += Date.now() - pausedAtRef.current;
      pausedAtRef.current = null;
    }
  }, [paused]);

  // One timer per slide (not a polling tick): fires when the remaining time is up.
  useEffect(() => {
    if (slides.length <= 1 || paused) return;
    const remaining = Math.max(0, ROTATE_MS - (Date.now() - slideStartRef.current));
    // Advance even if the window is hidden: skipping the advance used to leave no
    // timer scheduled, so rotation never resumed.
    const timer = setTimeout(() => goTo(activeIndex + 1), remaining);
    return () => clearTimeout(timer);
  }, [activeIndex, paused, slides.length, goTo]);

  useEffect(() => {
    const previous = lastActiveRef.current;
    lastActiveRef.current = activeIndex;
    if (previous == null || previous === activeIndex) return;
    setExitingIndex(previous);
    const timer = setTimeout(() => setExitingIndex(null), 450);
    return () => clearTimeout(timer);
  }, [activeIndex]);

  const active = slides[activeIndex];
  const tint = active?.coverImage?.color ?? DEFAULT_TINT;

  useEffect(() => {
    if (active) onTintChange?.(tint);
  }, [active, tint, onTintChange]);

  const nextIndex = slides.length > 1 ? (activeIndex + 1) % slides.length : null;

  const watchNow = async () => {
    if (!active?.id) return;
    setOpening(true);
    try {
      const resolved = await resolveProviderForAniListMedia({
        id: active.id,
        title: active.title,
        coverImage: active.coverImage,
      });
      if (resolved) {
        void navigate(showPathForResolved(active.id, resolved));
        return;
      }
      // No stream source has it yet: still open its title page (from AniList).
      void navigate(`/show/${active.id}`);
    } finally {
      setOpening(false);
    }
  };

  if (loading) return <HomeHeroSkeleton />;
  if (error || !active) {
    return error ? (
      <section aria-label="Popular this season" className="px-8 py-6 md:px-12">
        <p className="text-sm text-muted-foreground">{error}</p>
      </section>
    ) : null;
  }

  /** Active slide first, then the ones after it (wrapping), up to 5. */
  const queue = Array.from({ length: Math.min(5, slides.length) }, (_, k) => {
    const index = (activeIndex + k) % slides.length;
    return { show: slides[index], index };
  });

  return (
    <section
      ref={sectionRef}
      className="relative isolate h-[460px] w-full overflow-hidden xl:h-[520px]"
      aria-roledescription="carousel"
      aria-label="Popular this season"
      // Keyboard focus pauses; a mouse click (which also focuses) does not, or the
      // carousel would stay paused after clicking a poster.
      onFocus={(event) => {
        if ((event.target as HTMLElement).matches(":focus-visible")) setPaused(true);
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setPaused(false);
      }}
      onKeyDown={(event) => {
        if (event.key === "ArrowLeft") goTo(activeIndex - 1);
        if (event.key === "ArrowRight") goTo(activeIndex + 1);
      }}
    >
      {/* Render only what's visible or about to be: the current, outgoing and next slide. */}
      {slides.map((show, i) => {
        const state =
          i === activeIndex
            ? "active"
            : i === previousIndex
              ? "leaving"
              : i === nextIndex
                ? "next"
                : null;
        return state ? (
          <HeroSlide key={show.id ?? i} show={show} state={state} frozen={offscreen} />
        ) : null;
      })}

      {/* Legibility scrims, then the show's own color washed in from the bottom left. */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 z-20 bg-gradient-to-r from-background via-background/70 to-transparent"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 z-20 bg-gradient-to-t from-background via-background/20 to-background/30"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 z-20 opacity-50 mix-blend-soft-light"
        style={{
          background: `radial-gradient(ellipse 70% 90% at 10% 100%, ${tint}, transparent 70%)`,
        }}
      />

      <div className="relative z-30 mx-auto flex h-full w-full max-w-[1600px] items-end justify-between gap-10 px-8 pb-14 md:px-12">
        <div
          // Hovering the text pauses rotation while it's being read.
          onMouseEnter={() => setPaused(true)}
          onMouseLeave={() => setPaused(false)}
          className="flex max-w-xl flex-1 flex-col gap-5 xl:max-w-2xl"
          role="group"
          aria-roledescription="slide"
          aria-label={`${activeIndex + 1} of ${slides.length}: ${displayTitle(active, language)}`}
        >
          {/*
            Fixed-height stage, bottom-anchored: titles of any length never push the
            buttons around, and the outgoing and incoming text can overlap.
          */}
          <div className="relative h-[15rem] xl:h-[18rem]">
            {exitingIndex != null && slides[exitingIndex] && exitingIndex !== activeIndex ? (
              <HeroSlideText
                key={`out-${slides[exitingIndex].id ?? exitingIndex}`}
                show={slides[exitingIndex]}
                tint={slides[exitingIndex].coverImage?.color ?? DEFAULT_TINT}
                mode="exit"
              />
            ) : null}
            <HeroSlideText
              key={`in-${active.id ?? activeIndex}`}
              show={active}
              tint={tint}
              mode="enter"
            />
          </div>
          {/* Same actions on every slide, so they stay put instead of re-animating. */}
          <div className="flex items-center gap-3">
            <Button
              type="button"
              size="lg"
              onClick={() => void watchNow()}
              disabled={opening}
              className="h-11 gap-2 rounded-full px-6 font-semibold"
            >
              {opening ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Play className="h-4 w-4 fill-current" />
              )}
              Watch now
            </Button>
            <Button
              type="button"
              size="lg"
              variant="ghost"
              onClick={() =>
                void navigate({
                  pathname: "/search",
                  search: `?q=${encodeURIComponent(displayTitle(active, language))}`,
                })
              }
              className="h-11 gap-2 rounded-full px-5 text-foreground/80 hover:text-foreground"
            >
              <Search className="h-4 w-4" />
              Search
            </Button>
          </div>
        </div>

        {/*
          Up next: the slide queue as posters, sharing the buttons' baseline.
          The current show is the large ringed poster with the progress bar; clicking
          a smaller one jumps to it. When a slide advances, the next poster (same
          element, keyed by show) grows into the lead slot.
        */}
        {queue.length > 1 ? (
          <div
            onMouseEnter={() => setPaused(true)}
            onMouseLeave={() => setPaused(false)}
            className="hidden shrink-0 flex-col items-end gap-3 lg:flex"
          >
            <div className="flex items-center gap-1 text-xs text-foreground/60">
              <span className="mr-1">Up next</span>
              <button
                type="button"
                aria-label="Previous slide"
                onClick={() => goTo(activeIndex - 1)}
                className="flex h-7 w-7 items-center justify-center rounded-full transition-colors hover:bg-foreground/10 hover:text-foreground"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                aria-label="Next slide"
                onClick={() => goTo(activeIndex + 1)}
                className="flex h-7 w-7 items-center justify-center rounded-full transition-colors hover:bg-foreground/10 hover:text-foreground"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
            {/*
              Posters sit in fixed slots and move with transforms only (no layout):
              the lead flicks out toward the title, the next poster grows into its
              place, the rest slide left and a new one deals in from the right.
            */}
            <div role="tablist" aria-label="Slides" className="oa-rail relative">
              {exitingIndex != null &&
              slides[exitingIndex] &&
              !queue.some((q) => q.index === exitingIndex) ? (
                <span
                  key={`exit-${slides[exitingIndex].id ?? exitingIndex}`}
                  aria-hidden
                  className="oa-rail-slot pointer-events-none"
                  style={{ transform: "translate3d(0,0,0)" }}
                >
                  <span className="oa-rail-exit block">
                    <span className="block aspect-[2/3] w-full overflow-hidden rounded-xl bg-muted ring-1 ring-white/10">
                      <FallbackImage
                        sources={[
                          coverUrl(slides[exitingIndex]),
                          slides[exitingIndex].coverImage?.large,
                        ]}
                        className="h-full w-full object-cover"
                      />
                    </span>
                  </span>
                </span>
              ) : null}
              {queue.map(({ show, index }, position) => {
                const isActive = position === 0;
                return (
                  <button
                    key={show.id ?? index}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    aria-label={
                      isActive
                        ? `Now showing ${displayTitle(show, language)}`
                        : `Show ${displayTitle(show, language)}`
                    }
                    title={displayTitle(show, language)}
                    onClick={() => goTo(index)}
                    data-pos={position}
                    className="oa-rail-slot group/poster text-left"
                    style={{ "--pos": position } as React.CSSProperties}
                  >
                    <span className="oa-rail-enter flex flex-col gap-2">
                      <span
                        className="relative block aspect-[2/3] w-full overflow-hidden rounded-xl bg-muted ring-1 ring-white/10 transition-shadow duration-500"
                        style={
                          isActive
                            ? { boxShadow: `0 0 0 2px ${tint}, 0 24px 60px -18px ${tint}` }
                            : undefined
                        }
                      >
                        <FallbackImage
                          sources={[coverUrl(show), show.coverImage?.large]}
                          className="h-full w-full object-cover transition-transform duration-500 group-hover/poster:scale-105 motion-reduce:transition-none"
                        />
                        {isActive ? (
                          // One light sweep when a poster takes the lead.
                          <span
                            key={`shine-${activeIndex}`}
                            aria-hidden
                            className="oa-rail-shine pointer-events-none absolute inset-0"
                          />
                        ) : null}
                      </span>
                      {isActive ? (
                        // Time until the next slide; pauses with the carousel.
                        <span className="relative block h-1 overflow-hidden rounded-full bg-foreground/20">
                          <span
                            key={activeIndex}
                            className="absolute inset-0 origin-left rounded-full motion-reduce:hidden"
                            style={{
                              backgroundColor: tint,
                              animation: `oa-fill ${ROTATE_MS}ms linear forwards`,
                              animationPlayState: paused ? "paused" : "running",
                            }}
                          />
                        </span>
                      ) : (
                        // Same height as the progress bar, so every poster shares one bottom edge.
                        <span aria-hidden className="block h-1" />
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}
      </div>

      {slides.length > 1 ? (
        <div className="absolute bottom-5 right-8 z-30 flex items-center gap-2 md:right-12 lg:hidden">
          <button
            type="button"
            aria-label="Previous slide"
            onClick={() => goTo(activeIndex - 1)}
            className="flex h-8 w-8 items-center justify-center rounded-full text-foreground/70 transition-colors hover:bg-foreground/10 hover:text-foreground"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <div role="tablist" aria-label="Slides" className="flex items-center gap-1.5">
            {slides.map((show, i) => {
              const isActive = i === activeIndex;
              return (
                <button
                  key={show.id ?? i}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  aria-label={`Show ${displayTitle(show, language)}`}
                  title={displayTitle(show, language)}
                  onClick={() => goTo(i)}
                  className={cn(
                    "relative h-1.5 overflow-hidden rounded-full bg-foreground/25 transition-[width,background-color] duration-300 hover:bg-foreground/50",
                    isActive ? "w-10" : "w-4"
                  )}
                >
                  {isActive ? (
                    // Fills over the slide's duration: time until the next slide.
                    <span
                      key={activeIndex}
                      className="absolute inset-0 origin-left rounded-full motion-reduce:hidden"
                      style={{
                        backgroundColor: tint,
                        animation: `oa-fill ${ROTATE_MS}ms linear forwards`,
                        animationPlayState: paused ? "paused" : "running",
                      }}
                    />
                  ) : null}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            aria-label="Next slide"
            onClick={() => goTo(activeIndex + 1)}
            className="flex h-8 w-8 items-center justify-center rounded-full text-foreground/70 transition-colors hover:bg-foreground/10 hover:text-foreground"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      ) : null}
    </section>
  );
}
