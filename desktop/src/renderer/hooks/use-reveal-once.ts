import { useEffect, useRef, useState } from "react";

import { whenSplashGone } from "@/renderer/components/splash-screen";

/**
 * Drives the Home rail animations from CSS:
 * - `reveal`: "wait" until the element first scrolls into view (after the startup
 *   splash, so it isn't hidden beneath it), then "in" for good: the one-shot entrance.
 * - `inView`: whether it's on screen now, so looping animations pause off screen.
 */
export function useRevealOnce<T extends Element>(ready = true) {
  const ref = useRef<T>(null);
  const [reveal, setReveal] = useState<"wait" | "in">("wait");
  const [inView, setInView] = useState(false);
  const [splashGone, setSplashGone] = useState(false);
  useEffect(() => whenSplashGone(() => setSplashGone(true)), []);

  useEffect(() => {
    if (!ready || !splashGone) return;
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setReveal("in");
      setInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.some((e) => e.isIntersecting);
        setInView(visible);
        if (visible) setReveal("in");
      },
      { threshold: 0.12 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [ready, splashGone]);

  return { ref, reveal, inView };
}
