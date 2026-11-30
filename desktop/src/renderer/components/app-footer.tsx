import { ArrowUpRight } from "lucide-react";
import React, { useEffect, useRef, useState } from "react";

import { cn } from "@/renderer/lib/utils";

const PORTFOLIO_URL = "https://vivekknair.is-a.dev";
const OWNER = "vivekknair";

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

export function AppFooter() {
  const [version, setVersion] = useState<string | null>(null);
  const [lit, setLit] = useState(false);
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
    return () => {
      cancelled = true;
    };
  }, []);

  // Play the mark's reveal once, when the footer first becomes visible.
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setLit(true);
      return;
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) {
        setLit(true);
        observer.disconnect();
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <footer ref={ref} className="mt-auto w-full pt-8">
      <div className="mx-auto w-full max-w-[1600px] px-8 md:px-12">
        <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 border-t border-border/60 py-5 text-xs text-muted-foreground">
          {/* Tagline: the heart beats once on hover. */}
          <span className="group inline-flex items-center gap-2">
            <FooterMark lit={lit} />
            <span>
              made with{" "}
              <span className="inline-block origin-center group-hover:animate-[oa-heartbeat_700ms_ease-out_1] motion-reduce:animate-none">
                ❤️
              </span>{" "}
              + 🍵
            </span>
          </span>

          <span aria-hidden className="h-3 w-px bg-border" />

          {/* Owner: a Volt underline draws across on hover; opens the portfolio. */}
          <a
            href={PORTFOLIO_URL}
            onClick={(event) => {
              // Open the portfolio in the system browser, not inside the app.
              event.preventDefault();
              void window.urlOpener.openUrl(PORTFOLIO_URL);
            }}
            className="group relative inline-flex items-center gap-1 rounded-sm pb-0.5 text-foreground/80 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            © {new Date().getFullYear()}
            <span className="font-display font-bold tracking-tight">{OWNER}</span>
            <ArrowUpRight
              aria-hidden
              className="h-3 w-3 transition-transform duration-300 group-hover:-translate-y-px group-hover:translate-x-px motion-reduce:transition-none"
            />
            <span
              aria-hidden
              className="absolute inset-x-0 -bottom-px h-px origin-left scale-x-0 bg-primary transition-transform duration-300 ease-out group-hover:scale-x-100 group-focus-visible:scale-x-100 motion-reduce:transition-none"
            />
          </a>

          {version ? (
            <>
              <span aria-hidden className="h-3 w-px bg-border" />
              <span className="tabular-nums">v{version}</span>
            </>
          ) : null}
        </div>
      </div>
    </footer>
  );
}
