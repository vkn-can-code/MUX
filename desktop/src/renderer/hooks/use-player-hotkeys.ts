import { type RefObject, useEffect, useRef } from "react";

/** What a shortcut did, for the on-screen badge. */
export interface HotkeyFeedback {
  kind: "play" | "pause" | "seek" | "volume" | "mute" | "unmute";
  text: string;
}

/**
 * Player keyboard shortcuts that work without clicking the player first.
 * Listens on the window; skips when focus is inside the player (its own controls
 * handle keys there), in a text field, or in an open menu / select.
 *
 *   Space / K  play or pause      F  fullscreen       M  mute
 *   ← / →      back / forward 5s  J / L  10s          ↑ / ↓  volume
 *   0–9        jump to 0%–90%
 */
export function usePlayerHotkeys(
  videoRef: RefObject<HTMLVideoElement | null>,
  enabled = true,
  onFeedback?: (feedback: HotkeyFeedback) => void
): void {
  const feedbackRef = useRef(onFeedback);
  feedbackRef.current = onFeedback;

  useEffect(() => {
    const show = (feedback: HotkeyFeedback) => feedbackRef.current?.(feedback);
    const volumeText = (v: HTMLVideoElement) => `${Math.round(v.volume * 100)}%`;
    if (!enabled) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      const video = videoRef.current;
      if (!video || !video.isConnected) return;

      const playerRoot = video.closest(".oa-videojs-player") ?? video.parentElement;
      const target = event.target as HTMLElement | null;
      if (target && playerRoot?.contains(target)) return;
      if (target) {
        const tag = target.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable)
          return;
        if (target.closest('[role="combobox"],[role="listbox"],[role="menu"],[role="dialog"]'))
          return;
      }

      const seek = (delta: number) => {
        const duration = Number.isFinite(video.duration) ? video.duration : Infinity;
        video.currentTime = Math.min(duration, Math.max(0, video.currentTime + delta));
        show({ kind: "seek", text: `${delta > 0 ? "+" : "−"}${Math.abs(delta)}s` });
      };
      const key = event.key;
      let handled = true;
      switch (key) {
        case " ":
        case "k":
        case "K":
          if (video.paused) {
            void video.play().catch(() => undefined);
            show({ kind: "play", text: "Play" });
          } else {
            video.pause();
            show({ kind: "pause", text: "Pause" });
          }
          break;
        case "f":
        case "F":
          // Not from the mini player: leave it first (I or Esc).
          if (document.documentElement.classList.contains("oa-mini")) break;
          if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
          else void (playerRoot ?? video).requestFullscreen().catch(() => undefined);
          break;
        case "m":
        case "M":
          video.muted = !video.muted;
          show(
            video.muted
              ? { kind: "mute", text: "Muted" }
              : { kind: "unmute", text: volumeText(video) }
          );
          break;
        case "ArrowLeft":
          seek(-5);
          break;
        case "ArrowRight":
          seek(5);
          break;
        case "j":
        case "J":
          seek(-10);
          break;
        case "l":
        case "L":
          seek(10);
          break;
        case "ArrowUp":
          video.muted = false;
          video.volume = Math.min(1, Math.round((video.volume + 0.05) * 100) / 100);
          show({ kind: "volume", text: volumeText(video) });
          break;
        case "ArrowDown":
          video.volume = Math.max(0, Math.round((video.volume - 0.05) * 100) / 100);
          show(
            video.volume === 0
              ? { kind: "mute", text: "0%" }
              : { kind: "volume", text: volumeText(video) }
          );
          break;
        default:
          if (/^[0-9]$/.test(key) && Number.isFinite(video.duration) && video.duration > 0) {
            video.currentTime = (video.duration * Number(key)) / 10;
            show({ kind: "seek", text: `${Number(key) * 10}%` });
          } else {
            handled = false;
          }
      }
      if (handled) {
        // Stops Space from also "clicking" a focused button or scrolling the page.
        event.preventDefault();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [videoRef, enabled]);
}
