import { useEffect, useState } from "react";

/**
 * Subtitle look, shared by the player and Settings. Stored in localStorage and
 * applied through one small stylesheet that targets `video::cue`, rewritten only
 * when the preference changes (no per-frame work).
 */
export type SubtitleSize = "small" | "medium" | "large" | "xlarge";
export type SubtitleColor = "white" | "yellow" | "cyan" | "volt";
export type SubtitleBackground = "shadow" | "box" | "none";

export interface SubtitlePreferences {
  size: SubtitleSize;
  color: SubtitleColor;
  background: SubtitleBackground;
}

const STORAGE_KEY = "oa:subtitlePreferences";
const CHANGE_EVENT = "oa:subtitle-preferences-change";
const STYLE_ID = "oa-subtitle-style";

const DEFAULTS: SubtitlePreferences = { size: "medium", color: "white", background: "shadow" };

export const SUBTITLE_SIZES: Array<{ id: SubtitleSize; label: string; css: string }> = [
  { id: "small", label: "S", css: "3.2vh" },
  { id: "medium", label: "M", css: "4.2vh" },
  { id: "large", label: "L", css: "5.4vh" },
  { id: "xlarge", label: "XL", css: "6.6vh" },
];

export const SUBTITLE_COLORS: Array<{ id: SubtitleColor; label: string; css: string }> = [
  { id: "white", label: "White", css: "#FFFFFF" },
  { id: "yellow", label: "Yellow", css: "#FFE45C" },
  { id: "cyan", label: "Cyan", css: "#7DE3FF" },
  { id: "volt", label: "Volt", css: "#D4FF3A" },
];

export const SUBTITLE_BACKGROUNDS: Array<{ id: SubtitleBackground; label: string }> = [
  { id: "shadow", label: "Shadow" },
  { id: "box", label: "Box" },
  { id: "none", label: "None" },
];

function isOneOf<T extends string>(value: unknown, options: Array<{ id: T }>): value is T {
  return options.some((o) => o.id === value);
}

export function readSubtitlePreferences(): SubtitlePreferences {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULTS;
    const parsed = JSON.parse(raw) as Partial<SubtitlePreferences>;
    return {
      size: isOneOf(parsed.size, SUBTITLE_SIZES) ? parsed.size : DEFAULTS.size,
      color: isOneOf(parsed.color, SUBTITLE_COLORS) ? parsed.color : DEFAULTS.color,
      background: isOneOf(parsed.background, SUBTITLE_BACKGROUNDS)
        ? parsed.background
        : DEFAULTS.background,
    };
  } catch {
    return DEFAULTS;
  }
}

/** CSS declarations for a cue with these preferences (also used for previews). */
export function subtitleCueStyle(prefs: SubtitlePreferences): {
  color: string;
  fontSize: string;
  background: string;
  textShadow: string;
} {
  const color = SUBTITLE_COLORS.find((c) => c.id === prefs.color)?.css ?? "#FFFFFF";
  const fontSize = SUBTITLE_SIZES.find((s) => s.id === prefs.size)?.css ?? "4.2vh";
  return {
    color,
    fontSize,
    background: prefs.background === "box" ? "rgba(0, 0, 0, 0.78)" : "transparent",
    textShadow:
      prefs.background === "shadow"
        ? "0 0 4px #000, 0 0 4px #000, 1px 1px 2px #000, -1px -1px 2px #000"
        : "none",
  };
}

/** Writes the `video::cue` stylesheet for these preferences. */
export function applySubtitleStyle(prefs: SubtitlePreferences = readSubtitlePreferences()): void {
  const s = subtitleCueStyle(prefs);
  let el = document.getElementById(STYLE_ID) as HTMLStyleElement | null;
  if (!el) {
    el = document.createElement("style");
    el.id = STYLE_ID;
    document.head.appendChild(el);
  }
  el.textContent = `video::cue { color: ${s.color}; font-size: ${s.fontSize}; background: ${s.background}; text-shadow: ${s.textShadow}; }`;
}

export function updateSubtitlePreferences(
  patch: Partial<SubtitlePreferences>
): SubtitlePreferences {
  const next = { ...readSubtitlePreferences(), ...patch };
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Storage unavailable: still applies for this session.
  }
  applySubtitleStyle(next);
  window.dispatchEvent(new CustomEvent<SubtitlePreferences>(CHANGE_EVENT, { detail: next }));
  return next;
}

export function useSubtitlePreferences(): [
  SubtitlePreferences,
  (patch: Partial<SubtitlePreferences>) => void,
] {
  const [prefs, setPrefs] = useState<SubtitlePreferences>(readSubtitlePreferences);
  useEffect(() => {
    const onChange = (event: Event) => {
      setPrefs((event as CustomEvent<SubtitlePreferences>).detail);
    };
    window.addEventListener(CHANGE_EVENT, onChange);
    return () => window.removeEventListener(CHANGE_EVENT, onChange);
  }, []);
  return [prefs, updateSubtitlePreferences];
}
