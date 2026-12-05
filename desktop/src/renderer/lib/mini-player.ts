import { useSyncExternalStore } from "react";

/**
 * Whether the window is in mini player mode. The main process owns the window
 * change; this mirrors it and sets `html.oa-mini`, which the CSS uses to show
 * only the video.
 */
let active = false;
const listeners = new Set<() => void>();
let wired = false;

function apply(on: boolean) {
  active = on;
  document.documentElement.classList.toggle("oa-mini", on);
  for (const listener of listeners) listener();
}

function wire() {
  if (wired || typeof window === "undefined" || !window.windowControls) return;
  wired = true;
  window.windowControls.onMiniPlayerChange(apply);
  void window.windowControls.isMiniPlayer().then(apply);
}

export function setMiniPlayer(on: boolean): void {
  wire();
  void window.windowControls.setMiniPlayer(on);
}

export function isMiniPlayerActive(): boolean {
  return active;
}

export function useMiniPlayer(): boolean {
  wire();
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => active
  );
}
