import React, { useEffect, useState } from "react";

import { cn } from "@/renderer/lib/utils";

/**
 * Launch animation built from the MUX mark (5x5 dots):
 *   1. the dot field fades in as small dim dots
 *   2. the "M" is drawn: its dots swell and brighten along the stroke
 *      (up the left side, across the shoulders, down the right side)
 *   3. the Volt centre pops with one ring pulse
 *   4. the wordmark slides in, then the splash fades away
 * The app renders underneath the whole time, so no load time is added.
 * Transform/opacity only; unmounts when done. Click or Esc skips it.
 */

const GRID = [0, 1, 2, 3, 4];
const STEP = 19;
const START = 12;
const pos = (i: number) => START + i * STEP;

/** Stroke order of the M's large dots: [col, row]. */
const STROKE: Array<[number, number]> = [
  [0, 4],
  [0, 3],
  [0, 2],
  [0, 1],
  [0, 0], // up the left side
  [1, 1],
  [3, 1], // the shoulders
  [4, 0],
  [4, 1],
  [4, 2],
  [4, 3],
  [4, 4], // down the right side
];
const strokeIndex = new Map(STROKE.map(([c, r], i) => [`${c}-${r}`, i]));

const STROKE_START_MS = 300;
const STROKE_STEP_MS = 48;
const VOLT_MS = STROKE_START_MS + STROKE.length * STROKE_STEP_MS + 40; // ~916ms
const WORD_MS = VOLT_MS + 120;
const EXIT_MS = WORD_MS + 620; // fade out starts
const DONE_MS = EXIT_MS + 380; // unmount

/** Set once the splash starts leaving, so page entrances play where they can be seen. */
let splashGone = false;
const splashWaiters = new Set<() => void>();

function markSplashGone() {
  if (splashGone) return;
  splashGone = true;
  splashWaiters.forEach((cb) => cb());
  splashWaiters.clear();
}

/** Runs `cb` once the startup splash is leaving (now, if it already has). */
export function whenSplashGone(cb: () => void): () => void {
  if (splashGone) {
    cb();
    return () => undefined;
  }
  splashWaiters.add(cb);
  return () => splashWaiters.delete(cb);
}

export function SplashScreen() {
  const [phase, setPhase] = useState<"playing" | "leaving" | "done">(() => {
    // Battery saver turns animations off; reduced motion gets a brief static logo.
    if (document.documentElement.classList.contains("oa-saver")) return "done";
    return "playing";
  });

  useEffect(() => {
    if (phase === "done") return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const leave = setTimeout(() => setPhase("leaving"), reduced ? 500 : EXIT_MS);
    const done = setTimeout(() => setPhase("done"), reduced ? 800 : DONE_MS);
    const skip = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPhase("leaving");
    };
    window.addEventListener("keydown", skip);
    return () => {
      clearTimeout(leave);
      clearTimeout(done);
      window.removeEventListener("keydown", skip);
    };
    // Runs once on mount; later phase changes are driven by the timers above.
  }, []);

  useEffect(() => {
    if (phase !== "playing") markSplashGone();
  }, [phase]);

  // After a skip, remove the overlay once its fade-out finishes.
  useEffect(() => {
    if (phase !== "leaving") return;
    const t = setTimeout(() => setPhase("done"), 380);
    return () => clearTimeout(t);
  }, [phase]);

  if (phase === "done") return null;

  return (
    <div
      role="presentation"
      aria-hidden
      onClick={() => setPhase("leaving")}
      className={cn(
        "fixed inset-0 z-[70] flex items-center justify-center bg-background",
        phase === "leaving" && "oa-splash-out"
      )}
    >
      <div className={cn("flex items-center gap-5", phase === "leaving" && "oa-splash-shrink")}>
        <svg viewBox="0 0 100 100" className="h-24 w-24">
          {GRID.flatMap((row) =>
            GRID.map((col) => {
              const key = `${col}-${row}`;
              const cx = pos(col);
              const cy = pos(row);
              if (col === 2 && row === 2) {
                return (
                  <g key={key}>
                    <circle
                      cx={cx}
                      cy={cy}
                      r={8}
                      className="oa-splash-ring fill-none stroke-[hsl(var(--volt))]"
                      strokeWidth={2}
                      style={{ animationDelay: `${VOLT_MS + 120}ms` }}
                    />
                    <circle
                      cx={cx}
                      cy={cy}
                      r={8}
                      className="oa-splash-volt fill-[hsl(var(--volt))] stroke-foreground dark:stroke-transparent"
                      strokeWidth={2.4}
                      style={{ animationDelay: `${VOLT_MS}ms` }}
                    />
                  </g>
                );
              }
              const order = strokeIndex.get(key);
              if (order !== undefined) {
                // Starts looking like a field dot, then swells into the M.
                return (
                  <circle
                    key={key}
                    cx={cx}
                    cy={cy}
                    r={7.4}
                    className="oa-splash-grow"
                    style={{
                      animationDelay: `0ms, ${STROKE_START_MS + order * STROKE_STEP_MS}ms`,
                    }}
                  />
                );
              }
              return (
                <circle
                  key={key}
                  cx={cx}
                  cy={cy}
                  r={3.2}
                  className="oa-splash-field fill-foreground/20"
                  style={{ animationDelay: `${(row + col) * 18}ms` }}
                />
              );
            })
          )}
        </svg>
        <span
          className="oa-splash-word font-display text-5xl font-bold tracking-tight text-foreground"
          style={{ animationDelay: `${WORD_MS}ms` }}
        >
          MUX
        </span>
      </div>
    </div>
  );
}
