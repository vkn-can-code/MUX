import { Sparkles } from "lucide-react";
import React from "react";

import { Button } from "@/renderer/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/renderer/components/ui/popover";
import {
  type Anime4KInfo,
  type Anime4KMode,
  anime4kStepDownNote,
  setAnime4KStepDownNote,
} from "@/renderer/lib/anime4k";
import { usePlayerPreferences } from "@/renderer/lib/player-preferences";
import { cn } from "@/renderer/lib/utils";

const MODES: Array<{ id: Anime4KMode; label: string }> = [
  { id: "off", label: "Off" },
  { id: "sharpen", label: "Sharpen" },
  { id: "upscale", label: "Upscale" },
  { id: "max", label: "Max" },
];

const DESCRIPTIONS: Record<Anime4KMode, string> = {
  off: "Plays the video as it is.",
  sharpen: "Cleans up blur and line art at the video's own resolution. Light on the GPU.",
  upscale:
    "Restores and upscales to your screen with the Anime4K preset suited to the video's resolution.",
  max: "Strongest restore and upscale. Needs a capable graphics card.",
};

/** Player button for the Anime4K upscaler (runs on this computer's GPU, offline). */
export function UpscalerButton({
  open,
  onOpenChange,
  info,
  error,
  onModeChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  info: Anime4KInfo | null;
  /** The GPU couldn't run it this session. */
  error: boolean;
  onModeChange?: () => void;
}) {
  const [prefs] = usePlayerPreferences();
  const mode = prefs.anime4k;

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className={cn(
            "h-8 shrink-0 gap-1.5 border border-white/25 bg-white/[0.12] px-2 text-xs text-white shadow-sm hover:bg-white/[0.18] hover:text-white",
            mode !== "off" && "border-[hsl(var(--volt))]/70 text-[hsl(var(--volt))]"
          )}
          title="Upscaler (Anime4K)"
          aria-label="Upscaler (Anime4K)"
        >
          <Sparkles className="h-3.5 w-3.5" />
          {info && info.outputHeight > info.sourceHeight ? (
            <span className="tabular-nums">{info.outputHeight}p</span>
          ) : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="end"
        className="w-80 space-y-3 border-white/15 bg-black/90 text-white"
      >
        <UpscalerOptions info={info} error={error} onModeChange={onModeChange} />
      </PopoverContent>
    </Popover>
  );
}

/** Upscaler mode choice and status, for the player's settings panel. */
export function UpscalerOptions({
  info,
  error,
  onModeChange,
}: {
  info: Anime4KInfo | null;
  /** The GPU couldn't run it this session. */
  error: boolean;
  onModeChange?: () => void;
}) {
  const [prefs, updatePrefs] = usePlayerPreferences();
  const mode = prefs.anime4k;
  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <p className="text-xs text-white/60">Upscaler (Anime4K)</p>
        <div className="flex rounded-lg border border-white/15 p-0.5">
          {MODES.map((option) => (
            <button
              key={option.id}
              type="button"
              aria-pressed={mode === option.id}
              onClick={() => {
                onModeChange?.();
                setAnime4KStepDownNote(null);
                updatePrefs({ anime4k: option.id });
              }}
              className={cn(
                "flex-1 rounded-md px-2 py-1 text-xs transition-colors",
                mode === option.id
                  ? "bg-white text-black"
                  : "text-white/75 hover:bg-white/10 hover:text-white"
              )}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      {info ? (
        <p className="font-mono text-sm tabular-nums">
          {info.outputHeight > info.sourceHeight
            ? `${info.sourceHeight}p → ${info.outputHeight}p`
            : `${info.sourceHeight}p`}
          <span className="ml-2 font-sans text-xs text-white/50">{info.preset}</span>
        </p>
      ) : null}

      <p className="text-xs leading-relaxed text-white/60">
        {anime4kStepDownNote() ? (
          <p className="text-xs leading-relaxed text-amber-300">{anime4kStepDownNote()}</p>
        ) : null}
        {error
          ? "The upscaler couldn't start on this graphics card, so it's off."
          : DESCRIPTIONS[mode]}
      </p>
      <p className="text-[11px] leading-relaxed text-white/45">
        Runs on your graphics card, entirely on this computer. Works offline, including for
        downloads.
      </p>
    </div>
  );
}
