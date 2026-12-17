import { Loader2, Sparkles } from "lucide-react";
import React, { useEffect, useState } from "react";

import { Popover, PopoverContent, PopoverTrigger } from "@/renderer/components/ui/popover";
import { cn } from "@/renderer/lib/utils";
import type { UpscaleExportJob, UpscaleExportSize } from "@/shared/upscale-types";

const SIZES: Array<{ id: UpscaleExportSize; label: string; hint: string }> = [
  { id: "4k", label: "4K", hint: "3840 x 2160 video, made about as fast as it plays" },
  { id: "8k", label: "8K", hint: "7680 x 4320 video, takes about twice the episode's length" },
  {
    id: "16k",
    label: "16K",
    hint: "15360 x 8640 still frames (PNG), very large: for close-ups and prints",
  },
];

/** The latest export job for one download, kept live from the main process. */
function useExportJob(downloadId: string): UpscaleExportJob | null {
  const [job, setJob] = useState<UpscaleExportJob | null>(null);
  useEffect(() => {
    let cancelled = false;
    void window.upscaleExport.list().then((jobs) => {
      if (cancelled) return;
      const mine = jobs.filter((j) => j.downloadId === downloadId);
      setJob(mine[mine.length - 1] ?? null);
    });
    const unsubscribe = window.upscaleExport.onProgress((next) => {
      if (next.downloadId === downloadId) setJob(next);
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [downloadId]);
  return job;
}

/** Upscale a downloaded episode to a 4K/8K file (or 16K frames) with Line Field. */
export function UpscaleExportButton({ downloadId }: { downloadId: string }) {
  const job = useExportJob(downloadId);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const running = job?.status === "running";
  const percent =
    running && job.total > 0 ? Math.min(99, Math.floor((job.done / job.total) * 100)) : null;

  const start = (size: UpscaleExportSize) => {
    setError(null);
    window.upscaleExport.start(downloadId, size).catch((err: unknown) => {
      setError(
        err instanceof Error
          ? err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "")
          : String(err)
      );
    });
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="Upscale with Line Field"
          title={
            running
              ? `Upscaling${percent != null ? `: ${percent}%` : ""}`
              : "Upscale with Line Field"
          }
          className={cn(
            "flex h-8 items-center justify-center gap-1 rounded-full px-2 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground",
            running && "text-foreground"
          )}
        >
          {running ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Sparkles className="h-4 w-4" />
          )}
          {running && percent != null ? (
            <span className="text-xs tabular-nums">{percent}%</span>
          ) : null}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 space-y-3">
        <div className="space-y-1">
          <p className="text-sm font-medium">Upscale with Line Field</p>
          <p className="text-xs text-muted-foreground">
            Saves a sharper copy next to the episode: AI restore cleans the lines, then Line Field
            upscales them. Made on your graphics card; the original stays as it is.
          </p>
        </div>

        {running ? (
          <div className="space-y-2">
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
              <div
                className="h-full bg-primary transition-[width] duration-300"
                style={{ width: `${percent ?? 0}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>
                {job.size.toUpperCase()}: {percent != null ? `${percent}%` : "starting…"}
              </span>
              <button
                type="button"
                onClick={() => void window.upscaleExport.cancel(job.id)}
                className="rounded px-2 py-1 hover:bg-accent hover:text-foreground"
              >
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-1">
            {SIZES.map((size) => (
              <button
                key={size.id}
                type="button"
                onClick={() => start(size.id)}
                className="flex w-full flex-col items-start rounded-lg px-2 py-1.5 text-left hover:bg-accent"
              >
                <span className="text-sm font-medium">{size.label}</span>
                <span className="text-xs text-muted-foreground">{size.hint}</span>
              </button>
            ))}
          </div>
        )}

        {job?.status === "done" && job.outputPath ? (
          <button
            type="button"
            onClick={() => void window.download.openDownloadFolder(job.outputPath)}
            className="text-xs text-primary hover:underline"
          >
            {job.size.toUpperCase()} copy ready: show it
          </button>
        ) : null}
        {error || job?.status === "error" ? (
          <p className="text-xs text-destructive" role="alert">
            {error ?? job?.error}
          </p>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}
