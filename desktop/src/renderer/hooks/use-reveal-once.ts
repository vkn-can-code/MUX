import { useEffect, useRef, useState } from "react";

import { whenSplashGone } from "@/renderer/components/splash-screen";

/**
 * "wait" until the element first scrolls into view, then "in" for good. Drives
 * one-shot entrance animations in CSS ([data-reveal]); nothing runs afterwards.
 */
export function useRevealOnce<T extends Element>(ready = true) {
  const ref = useRef<T>(null);
  const [state, setState] = useState<"wait" | "in">("wait");

  // Wait for the startup splash to leave, or the entrance plays unseen beneath it.
  const [splashGone, setSplashGone] = useState(false);
  useEffect(() => whenSplashGone(() => setSplashGone(true)), []);

  useEffect(() => {
    if (!ready || !splashGone || state === "in") return;
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setState("in");
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setState("in");
          observer.disconnect();
        }
      },
      { threshold: 0.12 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [ready, splashGone, state]);

  return { ref, reveal: state };
}
