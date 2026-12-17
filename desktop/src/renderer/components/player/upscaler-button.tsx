import { Sparkles } from "lucide-react";
import React, { useEffect, useState } from "react";

import { Button } from "@/renderer/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/renderer/components/ui/popover";
import { forcedOutputFits, lineFieldMaxSide } from "@/renderer/lib/linefield";
import { usePlayerPreferences } from "@/renderer/lib/player-preferences";
import {
  type UpscalerInfo,
  type UpscalerMode,
  setUpscalerStepDownNote,
  upscalerStepDownNote,
} from "@/renderer/lib/upscaler";
import { cn } from "@/renderer/lib/utils";

const MODES: Array<{ id: UpscalerMode; label: string }> = [
  { id: "off", label: "Off" },
  { id: "linefield", label: "Line Field" },
];

const RESTORES: Array<{ id: "best" | "fast" | "off"; label: string }> = [
  { id: "best", label: "Best" },
  { id: "fast", label: "Fast" },
  { id: "off", label: "Off" },
];

const OUTPUTS: Array<{ id: "auto" | "8k" | "16k"; label: string }> = [
  { id: "auto", label: "Screen" },
  { id: "8k", label: "8K" },
  { id: "16k", label: "16K" },
];

const DESCRIPTIONS: Record<UpscalerMode, string> = {
  off: "Plays the video as it is.",
  linefield:
    "MUX's own upscaler for anime. Redraws edges and ink lines sharp at any size and leaves soft shading soft, with little work for the graphics card.",
};

/** Player button for the upscaler (runs on this computer's GPU, offline). */
export function UpscalerButton({
  open,
  onOpenChange,
  info,
  error,
  onModeChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  info: UpscalerInfo | null;
  /** The GPU couldn't run it this session. */
  error: boolean;
  onModeChange?: () => void;
}) {
  const [prefs] = usePlayerPreferences();
  const mode = prefs.upscaler;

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
          title="Upscaler"
          aria-label="Upscaler"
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

/** Upscaler choices and status, for the player's settings panel. */
export function UpscalerOptions({
  info,
  error,
  onModeChange,
}: {
  info: UpscalerInfo | null;
  /** The GPU couldn't run it this session. */
  error: boolean;
  onModeChange?: () => void;
}) {
  const [prefs, updatePrefs] = usePlayerPreferences();
  const mode = prefs.upscaler;
  const [maxSide, setMaxSide] = useState(0);
  useEffect(() => {
    let cancelled = false;
    void lineFieldMaxSide().then((side) => {
      if (!cancelled) setMaxSide(side);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  const stepDownNote = upscalerStepDownNote();
  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <p className="text-xs text-white/60">Upscaler</p>
        <Segmented
          options={MODES}
          value={mode}
          onChange={(next) => {
            onModeChange?.();
            setUpscalerStepDownNote(null);
            updatePrefs({ upscaler: next });
          }}
        />
      </div>

      {mode === "linefield" ? (
        <div className="space-y-1.5">
          <p className="text-xs text-white/60">AI restore</p>
          <Segmented
            options={RESTORES}
            value={prefs.lineFieldRestore}
            onChange={(id) => {
              setUpscalerStepDownNote(null);
              updatePrefs({ lineFieldRestore: id });
            }}
          />
          <p className="text-[11px] leading-relaxed text-white/45">
            {prefs.lineFieldRestore === "off"
              ? "Line Field alone: lightest on the graphics card."
              : "Cleans compression damage and blur and thins the ink lines before upscaling. Runs at the video's own size, so it costs the same at 4K or 16K."}
          </p>
        </div>
      ) : null}

      {mode === "linefield" ? (
        <div className="space-y-1.5">
          <p className="text-xs text-white/60">Output</p>
          <Segmented
            options={OUTPUTS.map((o) => ({
              ...o,
              disabled: o.id !== "auto" && !forcedOutputFits(o.id, maxSide),
            }))}
            value={prefs.upscaleOutput}
            onChange={(id) => {
              setUpscalerStepDownNote(null);
              updatePrefs({ upscaleOutput: id });
            }}
          />
          <p className="text-[11px] leading-relaxed text-white/45">
            {prefs.upscaleOutput === "auto"
              ? "Your screen's own pixels: the sharpest it can show."
              : "Rendered above your screen's resolution: edges get super-sampled smoothness. Uses much more of the graphics card."}
          </p>
        </div>
      ) : null}

      {mode !== "off" ? (
        <label className="flex cursor-pointer items-start justify-between gap-3">
          <span className="space-y-0.5">
            <span className="block text-sm text-white/85">Skip repeated frames</span>
            <span className="block text-[11px] leading-relaxed text-white/45">
              Anime repeats most drawings for 2 or 3 frames. Upscaling only the new ones saves
              graphics card work without changing the picture.
            </span>
          </span>
          <input
            type="checkbox"
            checked={prefs.frameReuse}
            onChange={(e) => updatePrefs({ frameReuse: e.target.checked })}
            className="mt-1 h-4 w-4 shrink-0 accent-[hsl(var(--volt))]"
          />
        </label>
      ) : null}

      {info ? (
        <p className="font-mono text-sm tabular-nums">
          {info.outputHeight > info.sourceHeight
            ? `${info.sourceHeight}p → ${info.outputHeight}p`
            : `${info.sourceHeight}p`}
          <span className="ml-2 font-sans text-xs text-white/50">{info.preset}</span>
        </p>
      ) : null}

      {stepDownNote ? (
        <p className="text-xs leading-relaxed text-amber-300">{stepDownNote}</p>
      ) : null}
      <p className="text-xs leading-relaxed text-white/60">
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

/** A row of mutually exclusive choices. */
function Segmented<T extends string>({
  options,
  value,
  onChange,
}: {
  options: Array<{ id: T; label: string; disabled?: boolean }>;
  value: T;
  onChange: (id: T) => void;
}) {
  return (
    <div className="flex rounded-lg border border-white/15 p-0.5">
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          aria-pressed={value === option.id}
          disabled={option.disabled}
          title={option.disabled ? "Too large for this graphics card" : undefined}
          onClick={() => onChange(option.id)}
          className={cn(
            "flex-1 rounded-md px-2 py-1 text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-35",
            value === option.id
              ? "bg-white text-black"
              : "text-white/75 hover:bg-white/10 hover:text-white"
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
