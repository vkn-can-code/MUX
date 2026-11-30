import React from "react";

import { cn } from "@/renderer/lib/utils";

/**
 * MUX dot-matrix "M": 5x5 grid. Large dots draw the M (both outer columns plus the
 * two inner shoulder dots), small dim dots fill the rest, and the centre is Volt.
 * Colours follow the theme: Bone dots on dark, Ink dots on light, where the Volt
 * centre also gets an Ink ring (it would vanish on Bone otherwise).
 */
const COLS = [0, 1, 2, 3, 4];
const isLarge = (col: number, row: number) =>
  col === 0 || col === 4 || (row === 1 && (col === 1 || col === 3));
const isCentre = (col: number, row: number) => col === 2 && row === 2;

export function BrandMark({
  className,
  tile = false,
  title = "MUX",
}: {
  className?: string;
  /** Draw the rounded Tile behind the dots (app-icon style). */
  tile?: boolean;
  title?: string;
}) {
  const step = tile ? 14 : 19;
  const start = tile ? 22 : 12;
  const pos = (i: number) => start + i * step;
  const big = tile ? 5.4 : 7.4;
  const small = tile ? 2.4 : 3.2;
  const centre = tile ? 6 : 8;

  return (
    <svg viewBox="0 0 100 100" role="img" aria-label={title} className={cn("shrink-0", className)}>
      {tile ? <rect width="100" height="100" rx="24" fill="#1C1C1C" /> : null}
      {COLS.flatMap((row) =>
        COLS.map((col) => {
          const key = `${col}-${row}`;
          if (isCentre(col, row)) {
            return (
              <circle
                key={key}
                cx={pos(col)}
                cy={pos(row)}
                r={centre}
                fill="hsl(var(--volt, 73 100% 61.4%))"
                className={tile ? undefined : "stroke-foreground dark:stroke-transparent"}
                strokeWidth={tile ? 0 : 2.4}
              />
            );
          }
          const large = isLarge(col, row);
          return (
            <circle
              key={key}
              cx={pos(col)}
              cy={pos(row)}
              r={large ? big : small}
              className={tile ? undefined : large ? "fill-foreground" : "fill-foreground/20"}
              fill={tile ? (large ? "#F5F5F0" : "#3A3A3A") : undefined}
            />
          );
        })
      )}
    </svg>
  );
}

/** Mark plus the MUX wordmark in Space Grotesk Bold. */
export function BrandLockup({
  className,
  markClassName,
}: {
  className?: string;
  markClassName?: string;
}) {
  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <BrandMark className={cn("h-5 w-5", markClassName)} />
      <span className="font-display text-[15px] font-bold leading-none tracking-tight">MUX</span>
    </span>
  );
}
