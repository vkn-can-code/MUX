import { FastForward, Pause, Play, Volume2, VolumeX } from "lucide-react";
import React, { useCallback, useEffect, useRef, useState } from "react";

import type { HotkeyFeedback } from "@/renderer/hooks/use-player-hotkeys";

const ICONS = {
  play: Play,
  pause: Pause,
  seek: FastForward,
  volume: Volume2,
  unmute: Volume2,
  mute: VolumeX,
} as const;

/**
 * Small centred badge showing what a keyboard shortcut did. `show` is passed to
 * usePlayerHotkeys; each call restarts the fade (opacity/transform only).
 */
export function useHotkeyBadge(): {
  show: (feedback: HotkeyFeedback) => void;
  badge: React.ReactNode;
} {
  const [state, setState] = useState<(HotkeyFeedback & { n: number }) | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const show = useCallback((feedback: HotkeyFeedback) => {
    setState((prev) => ({ ...feedback, n: (prev?.n ?? 0) + 1 }));
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setState(null), 750);
  }, []);

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    []
  );

  const Icon = state ? ICONS[state.kind] : null;
  const flip = state?.kind === "seek" && state.text.startsWith("−");
  const badge =
    state && Icon ? (
      <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center">
        <div
          key={state.n}
          className="oa-hotkey-badge flex items-center gap-2 rounded-2xl bg-black/65 px-4 py-2.5 text-white shadow-lg"
          role="status"
          aria-live="polite"
        >
          <Icon className={flip ? "h-5 w-5 -scale-x-100" : "h-5 w-5"} />
          <span className="text-sm font-semibold tabular-nums">{state.text}</span>
        </div>
      </div>
    ) : null;

  return { show, badge };
}
