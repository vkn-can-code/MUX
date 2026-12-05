import React, { useEffect, useMemo, useRef, useState } from "react";

import { watchedRatio } from "@/renderer/lib/player-preferences";
import { cn } from "@/renderer/lib/utils";

/** Which dots of the 5x5 MUX "M" are large (the letter) vs small (the field). */
const isLarge = (col: number, row: number) =>
  col === 0 || col === 4 || (row === 1 && (col === 1 || col === 3));

/**
 * Footer mark: the MUX dots light up one by one, once, the first time the footer
 * scrolls into view. Static afterwards (no loop), so it costs nothing at rest.
 */
function FooterMark({ lit }: { lit: boolean }) {
  return (
    <svg viewBox="0 0 100 100" className="h-4 w-4 shrink-0" aria-hidden>
      {[0, 1, 2, 3, 4].flatMap((row) =>
        [0, 1, 2, 3, 4].map((col) => {
          const centre = col === 2 && row === 2;
          const large = isLarge(col, row);
          // Reading order (row by row) for the reveal.
          const order = row * 5 + col;
          return (
            <circle
              key={`${col}-${row}`}
              cx={12 + col * 19}
              cy={12 + row * 19}
              r={centre ? 8 : large ? 7.4 : 3.2}
              className={cn(
                centre
                  ? "fill-[hsl(var(--volt))]"
                  : large
                    ? "fill-foreground"
                    : "fill-foreground/20",
                "transition-opacity duration-300 motion-reduce:transition-none",
                lit ? "opacity-100" : "opacity-0"
              )}
              style={{ transitionDelay: lit ? `${order * 22}ms` : "0ms" }}
            />
          );
        })
      )}
    </svg>
  );
}

/** Subtitle-style taglines; one shows at a time and cross-fades to the next. */
const TAGLINES = [
  "One more episode. We won't tell.",
  "Skip the intro, never the story.",
  "Made for the 2 a.m. binge.",
  "Plot armor sold separately.",
  "Brewed with ❤️ + 🍵",
  "Your next arc starts here.",
  "No filler. Just episodes.",
];
const TAGLINE_MS = 6000;

/**
 * App version as an episode tag: the major version is the season, the minor
 * the episode, and a patch a ".5"-style half episode. 1.2.0 -> "S1 · E02",
 * 1.2.1 -> "S1 · E02.1", 2.0.0 -> "S2 · E00".
 */
function toEpisodeTag(version: string): string | null {
  const m = /^(\d+)\.(\d+)\.(\d+)/.exec(version);
  if (!m) return null;
  const [, major, minor, patch] = m;
  return `S${major} · E${minor.padStart(2, "0")}${patch === "0" ? "" : `.${patch}`}`;
}

export function AppFooter() {
  const [version, setVersion] = useState<string | null>(null);
  const [finished, setFinished] = useState<number | null>(null);
  const [lit, setLit] = useState(false);
  const [inView, setInView] = useState(false);
  const [line, setLine] = useState(() => Math.floor(Math.random() * TAGLINES.length));
  const ref = useRef<HTMLElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    void window.app
      .version()
      .then((v) => {
        if (!cancelled) setVersion(v);
      })
      .catch(() => {
        // version is optional
      });
    void window.recentlyWatched
      .read()
      .then((entries) => {
        if (cancelled) return;
        // Same rule as the episode lists: the watched threshold from Settings.
        const finishedAt = watchedRatio();
        const count = entries.filter(
          (e) => e.totalDurationMs > 0 && e.currentDurationMs / e.totalDurationMs >= finishedAt
        ).length;
        setFinished(count);
      })
      .catch(() => {
        // the stat is optional
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Light the mark once on first view; rotate taglines only while visible.
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setLit(true);
      return;
    }
    const observer = new IntersectionObserver(([entry]) => {
      const visible = Boolean(entry?.isIntersecting);
      setInView(visible);
      if (visible) setLit(true);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!inView) return;
    const still =
      document.documentElement.classList.contains("oa-saver") ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (still) return;
    const id = setInterval(() => {
      if (!document.hidden) setLine((i) => (i + 1) % TAGLINES.length);
    }, TAGLINE_MS);
    return () => clearInterval(id);
  }, [inView]);

  const episodeTag = useMemo(() => (version ? toEpisodeTag(version) : null), [version]);

  return (
    <footer ref={ref} className="mt-auto w-full pt-8">
      {/* Same width and side padding as the pages, so the rule lines up with them. */}
      <div className="mx-auto w-full max-w-[1600px] px-6 md:px-8">
        <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 border-t border-border/60 py-5 text-xs text-muted-foreground">
          <span className="inline-flex min-w-0 items-center gap-2.5">
            <FooterMark lit={lit} />
            {/* Subtitle-style caption: keyed so each new line plays the fade-in. */}
            <span className="relative overflow-hidden rounded-md bg-foreground/[0.06] px-2.5 py-1">
              <span
                key={line}
                aria-live="off"
                className="oa-caption-in block whitespace-nowrap font-medium text-foreground/85"
              >
                {TAGLINES[line]}
              </span>
            </span>
          </span>

          {finished ? (
            <>
              <span aria-hidden className="h-3 w-px bg-border" />
              <span>
                <span className="font-display font-bold tabular-nums text-foreground">
                  {finished.toLocaleString()}
                </span>{" "}
                {finished === 1 ? "episode" : "episodes"} finished
              </span>
            </>
          ) : null}

          {episodeTag ? (
            <>
              <span aria-hidden className="h-3 w-px bg-border" />
              <span
                title={`MUX v${version ?? ""}`}
                className="inline-flex items-center gap-1.5 rounded-full border border-border px-2 py-0.5 font-mono text-[11px] tabular-nums"
              >
                <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-[hsl(var(--volt))]" />
                {episodeTag}
              </span>
            </>
          ) : null}
        </div>
      </div>
    </footer>
  );
}
