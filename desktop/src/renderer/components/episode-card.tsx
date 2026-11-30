import { Check, CheckCircle2, Download, Loader2 } from "lucide-react";
import React, { type ReactNode } from "react";

import { cn } from "@/renderer/lib/utils";

import { FallbackImage } from "./fallback-image";
import { Badge } from "./ui/badge";

/** Renders as `M:SS`, or `H:MM:SS` when an hour or longer. */
function formatDurationMs(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "0:00";
  const totalSec = Math.floor(ms / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const ss = String(s).padStart(2, "0");
  if (h > 0) {
    return `${h}:${String(m).padStart(2, "0")}:${ss}`;
  }
  return `${m}:${ss}`;
}

function durationBadgeText(totalDurationMs: number, currentDurationMs?: number): string {
  const total = formatDurationMs(totalDurationMs);
  if (currentDurationMs != null && Number.isFinite(currentDurationMs)) {
    return `${formatDurationMs(currentDurationMs)}/${total}`;
  }
  return total;
}

export type EpisodeCardProps = {
  thumbnailUrl?: string | null;
  /** Used when `thumbnailUrl` fails to load (e.g. the show cover). */
  fallbackThumbnailUrl?: string | null;
  /** Shown inside the glass badge. Defaults to `Episode {episodeIndex}` when `episodeIndex` is set. */
  badge?: ReactNode;
  episodeIndex?: number;
  /** Line below the badge (e.g. episode title or show name). */
  subtitle?: string | null;
  onClick: (event: React.MouseEvent<HTMLButtonElement>) => void;
  disabled?: boolean;
  /** Selection mode: clicking selects instead of playing, and a checkbox replaces the download button. */
  selectable?: boolean;
  selected?: boolean;
  /** Watch progress from 0 to 1; shows a bar along the bottom of the thumbnail. */
  progress?: number;
  /** Fully watched (from history or the AniList list): dims the card and adds a badge. */
  watched?: boolean;
  className?: string;
  /** `carousel`: fixed width and `data-carousel-item` for horizontal scroll rows. */
  layout?: "grid" | "carousel";
  /** When set, shows a glass badge top-right: `24:00`, or `12:34/24:00` if `currentDurationMs` is also set. */
  totalDurationMs?: number;
  currentDurationMs?: number;
  onDownload?: () => void;
  downloadStatus?: "idle" | "downloading" | "completed" | "error";
};

export function EpisodeCard({
  thumbnailUrl,
  fallbackThumbnailUrl,
  badge,
  episodeIndex,
  subtitle,
  onClick,
  disabled,
  className,
  layout = "grid",
  totalDurationMs,
  currentDurationMs,
  onDownload,
  downloadStatus = "idle",
  selectable = false,
  selected = false,
  progress,
  watched = false,
}: EpisodeCardProps) {
  const progressPct =
    progress != null && Number.isFinite(progress) ? Math.max(0, Math.min(1, progress)) * 100 : 0;
  const badgeContent = badge ?? (episodeIndex != null ? `Episode ${episodeIndex}` : null);

  const durationLabel =
    totalDurationMs != null && Number.isFinite(totalDurationMs) && totalDurationMs >= 0
      ? durationBadgeText(totalDurationMs, currentDurationMs)
      : null;

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      {...(selectable ? { role: "checkbox", "aria-checked": selected } : {})}
      {...(layout === "carousel" ? { "data-carousel-item": true } : {})}
      className={cn(
        "group text-left focus-visible:outline-none disabled:opacity-60",
        layout === "carousel" && "flex-shrink-0 w-60 sm:w-72",
        layout === "grid" && "w-full",
        className
      )}
    >
      <div
        className={cn(
          "relative w-full rounded-2xl border-2 border-border p-[3px] box-border transition-all group-hover:border-primary/80 group-hover:shadow-[0_0_0_1px_rgba(129,140,248,0.7)] group-focus-visible:border-primary/80 group-focus-visible:shadow-[0_0_0_1px_rgba(129,140,248,0.7)] h-40",
          selected && "border-primary shadow-[0_0_0_1px_rgba(129,140,248,0.7)]"
        )}
      >
        <div className="relative h-full w-full overflow-hidden rounded-lg bg-muted">
          <FallbackImage
            sources={[thumbnailUrl, fallbackThumbnailUrl]}
            className={cn(
              "h-full w-full object-cover transition-[filter]",
              watched && "brightness-[0.6] group-hover:brightness-100"
            )}
          />
          <div
            className={cn(
              "absolute inset-0 bg-gradient-to-t from-black/80 via-black/35 to-transparent transition-colors",
              selected && "bg-primary/15"
            )}
          />
          {selectable ? (
            <span
              aria-hidden
              className={cn(
                "absolute top-2.5 left-2.5 z-[2] flex h-7 w-7 items-center justify-center rounded-lg border backdrop-blur-md transition-all duration-150",
                selected
                  ? "border-primary bg-primary text-primary-foreground scale-100"
                  : "border-white/40 bg-black/40 text-transparent group-hover:border-white/70"
              )}
            >
              {downloadStatus === "completed" && !selected ? (
                <CheckCircle2 className="h-3.5 w-3.5 text-green-400" />
              ) : (
                <Check
                  className={cn(
                    "h-4 w-4 transition-transform duration-150 motion-reduce:transition-none",
                    selected ? "scale-100" : "scale-50"
                  )}
                  strokeWidth={3}
                />
              )}
            </span>
          ) : onDownload != null ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onDownload();
              }}
              disabled={disabled || downloadStatus === "downloading"}
              title={
                downloadStatus === "completed"
                  ? "Downloaded"
                  : downloadStatus === "downloading"
                    ? "Downloading..."
                    : "Download episode"
              }
              className="absolute top-2.5 left-2.5 z-[2] flex h-7 w-7 items-center justify-center rounded-lg bg-black/50 text-white backdrop-blur-md transition-all hover:bg-black/80 hover:scale-105 active:scale-95 border border-white/20"
            >
              {downloadStatus === "downloading" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : downloadStatus === "completed" ? (
                <CheckCircle2 className="h-3.5 w-3.5 text-green-400" />
              ) : (
                <Download className="h-3.5 w-3.5 text-white/90" />
              )}
            </button>
          ) : null}
          {watched && durationLabel == null ? (
            <div className="pointer-events-none absolute top-0 right-0 z-[1] p-2.5">
              <Badge variant="glass" className="gap-1 text-white hover:bg-transparent/20">
                <Check className="h-3 w-3" strokeWidth={3} />
                Watched
              </Badge>
            </div>
          ) : null}
          {progressPct > 0 && !watched ? (
            <div
              className="absolute inset-x-0 bottom-0 z-[1] h-1 bg-white/20"
              role="progressbar"
              aria-label="Watched"
              aria-valuenow={Math.round(progressPct)}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <div className="h-full bg-primary" style={{ width: `${progressPct}%` }} />
            </div>
          ) : null}
          {durationLabel != null ? (
            <div className="pointer-events-none absolute top-0 right-0 z-[1] p-2.5">
              <Badge
                variant="glass"
                className="cursor-default tabular-nums text-white hover:bg-transparent/20"
              >
                {durationLabel}
              </Badge>
            </div>
          ) : null}
          <div className="absolute bottom-0 left-0 right-0 p-3 text-white">
            {badgeContent != null && (
              <Badge variant="glass" className="cursor-default hover:bg-transparent/20 text-white">
                {badgeContent}
              </Badge>
            )}
            {subtitle ? (
              <p className="mt-1 line-clamp-2 text-sm font-semibold">{subtitle}</p>
            ) : null}
          </div>
        </div>
      </div>
    </button>
  );
}
