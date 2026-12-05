import { Download, Loader2 } from "lucide-react";
import React, { useEffect, useState } from "react";

import { Button } from "@/renderer/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/renderer/components/ui/dialog";
import { cn } from "@/renderer/lib/utils";

export type DownloadMode = "sub" | "dub";

export interface DownloadQualityOption {
  id: string;
  label: string;
  height?: number;
  bandwidth?: number;
}

/** What the user picked: an exact rendition (single episode) or a preference (batch). */
export type QualityChoice =
  | { kind: "exact"; id: string }
  | { kind: "preset"; preset: QualityPreset };

export type QualityPreset = "best" | "1080" | "720" | "480" | "smallest";

const PRESETS: Array<{ value: QualityPreset; label: string }> = [
  { value: "best", label: "Best" },
  { value: "1080", label: "1080p" },
  { value: "720", label: "720p" },
  { value: "480", label: "480p" },
  { value: "smallest", label: "Smallest" },
];

const PREFS_KEY = "oa:downloadPrefs";

interface DownloadPrefs {
  mode: DownloadMode;
  preset: QualityPreset;
}

function readPrefs(): DownloadPrefs {
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (raw) return { mode: "sub", preset: "best", ...(JSON.parse(raw) as Partial<DownloadPrefs>) };
  } catch {
    // fall through
  }
  return { mode: "sub", preset: "best" };
}

function writePrefs(prefs: DownloadPrefs): void {
  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // per-session only
  }
}

function rank(q: DownloadQualityOption): number {
  return q.height ?? Math.round((q.bandwidth ?? 0) / 1000);
}

/**
 * Resolves a choice against an episode's actual renditions. Presets take the
 * highest rendition at or below the target, else the lowest one available.
 */
export function pickQuality(
  qualities: DownloadQualityOption[] | undefined,
  choice: QualityChoice | undefined
): DownloadQualityOption | undefined {
  if (!qualities?.length) return undefined;
  const sorted = [...qualities].sort((a, b) => rank(b) - rank(a));
  if (!choice) return sorted[0];
  if (choice.kind === "exact") return sorted.find((q) => q.id === choice.id) ?? sorted[0];
  if (choice.preset === "best") return sorted[0];
  if (choice.preset === "smallest") return sorted[sorted.length - 1];
  const target = Number(choice.preset);
  return (
    sorted.find((q) => (q.height ?? 0) <= target && q.height != null) ?? sorted[sorted.length - 1]
  );
}

/** "About 340 MB" from a stream's bitrate and the episode length, or null if unknown. */
function estimateBytes(
  q: DownloadQualityOption | undefined,
  minutes: number | null
): number | null {
  if (!q?.bandwidth || !minutes) return null;
  return (q.bandwidth / 8) * minutes * 60;
}

function formatSize(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(bytes >= 1e10 ? 0 : 1)} GB`;
  return `${Math.max(1, Math.round(bytes / 1e6 / 10) * 10)} MB`;
}

export function DownloadOptionsDialog({
  open,
  onOpenChange,
  episodes,
  showTitle,
  availableModes,
  defaultMode,
  fetchQualities,
  episodeMinutes = null,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Episode numbers being downloaded. One = exact quality list; several = presets. */
  episodes: string[];
  showTitle: string;
  availableModes: Record<DownloadMode, boolean>;
  defaultMode: DownloadMode;
  /**
   * Loads the (first) episode's renditions for a mode: the exact list for one
   * episode, and the basis of the size estimate for several.
   */
  fetchQualities?: (mode: DownloadMode) => Promise<DownloadQualityOption[]>;
  /** Episode length in minutes, for the size estimate. */
  episodeMinutes?: number | null;
  onConfirm: (options: { mode: DownloadMode; quality: QualityChoice }) => void;
}) {
  const single = episodes.length === 1;
  const [mode, setMode] = useState<DownloadMode>(defaultMode);
  const [preset, setPreset] = useState<QualityPreset>("best");
  const [exactId, setExactId] = useState<string | null>(null);
  const [qualities, setQualities] = useState<DownloadQualityOption[] | null>(null);
  const [loadingQualities, setLoadingQualities] = useState(false);
  const [qualityError, setQualityError] = useState<string | null>(null);

  // Start from the remembered choice, limited to what this show offers.
  useEffect(() => {
    if (!open) return;
    const prefs = readPrefs();
    const preferred = availableModes[prefs.mode] ? prefs.mode : defaultMode;
    setMode(availableModes[preferred] ? preferred : availableModes.sub ? "sub" : "dub");
    setPreset(prefs.preset);
    // Depends on the two booleans, not the object (a new one is passed each render).
  }, [open, availableModes.sub, availableModes.dub, defaultMode]);

  // Load the renditions whenever the mode changes (one episode: to pick from;
  // several: to estimate the size of each preset).
  useEffect(() => {
    if (!open || !fetchQualities) return;
    let cancelled = false;
    setLoadingQualities(true);
    setQualityError(null);
    setQualities(null);
    fetchQualities(mode)
      .then((list) => {
        if (cancelled) return;
        setQualities(list);
        const preferred = pickQuality(list, { kind: "preset", preset: readPrefs().preset });
        setExactId(preferred?.id ?? null);
      })
      .catch((err: unknown) => {
        if (!cancelled)
          setQualityError(err instanceof Error ? err.message : "Couldn't load qualities.");
      })
      .finally(() => {
        if (!cancelled) setLoadingQualities(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, single, mode, fetchQualities]);

  const confirm = () => {
    const quality: QualityChoice =
      single && exactId ? { kind: "exact", id: exactId } : { kind: "preset", preset };
    // Remember the mode, and the preset (or the height of the exact pick) for next time.
    const exact = qualities?.find((q) => q.id === exactId);
    const rememberedPreset: QualityPreset =
      single && exact?.height
        ? exact.height >= 1080
          ? "1080"
          : exact.height >= 720
            ? "720"
            : "480"
        : preset;
    writePrefs({ mode, preset: rememberedPreset });
    onConfirm({ mode, quality });
    onOpenChange(false);
  };

  const sortedQualities = qualities ? [...qualities].sort((a, b) => rank(b) - rank(a)) : [];
  const chosen = single
    ? sortedQualities.find((q) => q.id === exactId)
    : pickQuality(qualities ?? undefined, { kind: "preset", preset });
  const perEpisode = estimateBytes(chosen, episodeMinutes);
  const sizeText =
    perEpisode == null
      ? null
      : single
        ? `About ${formatSize(perEpisode)}`
        : `About ${formatSize(perEpisode)} per episode, ${formatSize(perEpisode * episodes.length)} in total`;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>
            {single ? `Download episode ${episodes[0]}` : `Download ${episodes.length} episodes`}
          </DialogTitle>
          <DialogDescription className="line-clamp-1">{showTitle}</DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-5 pt-2">
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-sm font-medium">Audio</legend>
            <div role="radiogroup" className="grid grid-cols-2 gap-2">
              {(["sub", "dub"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={mode === m}
                  disabled={!availableModes[m]}
                  onClick={() => setMode(m)}
                  className={cn(
                    "rounded-xl border px-3 py-2.5 text-left text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-40",
                    mode === m
                      ? "border-primary bg-primary/10"
                      : "border-border hover:border-foreground/30"
                  )}
                >
                  <span className="block font-medium">{m === "sub" ? "Subtitled" : "Dubbed"}</span>
                  <span className="text-xs text-muted-foreground">
                    {availableModes[m]
                      ? m === "sub"
                        ? "Japanese audio"
                        : "English audio"
                      : "Not available"}
                  </span>
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-sm font-medium">Quality</legend>
            {single ? (
              loadingQualities ? (
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Checking available qualities...
                </p>
              ) : qualityError ? (
                <p className="text-sm text-destructive">{qualityError}</p>
              ) : sortedQualities.length > 1 ? (
                <div role="radiogroup" className="flex flex-wrap gap-2">
                  {sortedQualities.map((q) => (
                    <button
                      key={q.id}
                      type="button"
                      role="radio"
                      aria-checked={exactId === q.id}
                      onClick={() => setExactId(q.id)}
                      className={cn(
                        "rounded-full border px-3.5 py-1.5 text-sm tabular-nums transition-colors",
                        exactId === q.id
                          ? "border-primary bg-primary/10 font-medium"
                          : "border-border hover:border-foreground/30"
                      )}
                    >
                      {q.label}
                    </button>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">
                  {sortedQualities[0]?.label
                    ? `${sortedQualities[0].label} (the only quality offered)`
                    : "Source quality (the only quality offered)"}
                </p>
              )
            ) : (
              <>
                <div role="radiogroup" className="flex flex-wrap gap-2">
                  {PRESETS.map((p) => (
                    <button
                      key={p.value}
                      type="button"
                      role="radio"
                      aria-checked={preset === p.value}
                      onClick={() => setPreset(p.value)}
                      className={cn(
                        "rounded-full border px-3.5 py-1.5 text-sm transition-colors",
                        preset === p.value
                          ? "border-primary bg-primary/10 font-medium"
                          : "border-border hover:border-foreground/30"
                      )}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
                <p className="text-xs text-muted-foreground">
                  Each episode uses the closest quality it offers at or below your pick.
                </p>
              </>
            )}
            {sizeText ? (
              <p className="text-xs text-muted-foreground">
                {sizeText}
                {chosen?.label && !single ? ` (${chosen.label} for episode ${episodes[0]})` : ""}.
                Sizes are estimated from the stream's bitrate.
              </p>
            ) : null}
          </fieldset>

          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              onClick={confirm}
              disabled={!availableModes[mode] || (single && loadingQualities)}
              className="gap-2"
            >
              <Download className="h-4 w-4" />
              {single ? "Download" : `Download ${episodes.length}`}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
