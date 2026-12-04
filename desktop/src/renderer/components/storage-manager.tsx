import { HardDrive, Loader2, Trash2 } from "lucide-react";
import React, { useCallback, useEffect, useState } from "react";

import { Button } from "@/renderer/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/renderer/components/ui/select";
import { Switch } from "@/renderer/components/ui/switch";
import type { DownloadSettings, DownloadStorageUsage } from "@/shared/download-types";

const KEEP_DAY_OPTIONS = [0, 1, 3, 7, 14, 30] as const;

export function formatStorageBytes(bytes: number | null | undefined): string {
  if (bytes == null || !Number.isFinite(bytes) || bytes <= 0) return "0 MB";
  const gb = bytes / 1024 ** 3;
  if (gb >= 1) return `${gb.toFixed(gb >= 100 ? 0 : 1)} GB`;
  return `${Math.max(1, Math.round(bytes / 1024 ** 2))} MB`;
}

/**
 * Disk use of finished downloads (per title, plus free space on the disk) and
 * the auto-delete-watched setting. `refreshKey` changes whenever the library does.
 */
export function StorageManager({ refreshKey }: { refreshKey: number }) {
  const [usage, setUsage] = useState<DownloadStorageUsage | null>(null);
  const [settings, setSettings] = useState<DownloadSettings | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [u, s] = await Promise.all([
      window.download.getStorageUsage(),
      window.download.getSettings(),
    ]);
    setUsage(u);
    setSettings(s);
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const saveSettings = async (patch: Partial<DownloadSettings>) => {
    setSettings(await window.download.setSettings(patch));
  };

  const deleteIds = async (key: string, ids: string[], label: string) => {
    if (ids.length === 0) return;
    if (!window.confirm(`Delete ${label}? The files are removed from your disk.`)) return;
    setBusy(key);
    try {
      await window.download.deleteFiles(ids);
      await load();
    } finally {
      setBusy(null);
    }
  };

  if (!usage || !settings) return null;

  const total = usage.totalDiskBytes ?? 0;
  const free = usage.freeBytes ?? 0;
  const otherUsed = Math.max(0, total - free - usage.usedBytes);
  const pct = (n: number) => (total > 0 ? `${Math.min(100, (n / total) * 100)}%` : "0%");
  const watchedIds = usage.shows.flatMap((s) => s.watchedIds);

  return (
    <section className="flex flex-col gap-4 rounded-2xl border border-border p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-muted">
            <HardDrive className="h-5 w-5 text-muted-foreground" />
          </div>
          <div>
            <h2 className="text-lg font-medium">Storage</h2>
            <p className="text-sm text-muted-foreground">
              MUX downloads use {formatStorageBytes(usage.usedBytes)}
              {usage.freeBytes != null
                ? ` · ${formatStorageBytes(usage.freeBytes)} free on this disk`
                : ""}
            </p>
          </div>
        </div>
        {watchedIds.length > 0 ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy !== null}
            onClick={() => {
              void deleteIds("watched", watchedIds, `${watchedIds.length} watched episode(s)`);
            }}
          >
            {busy === "watched" ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Trash2 className="mr-2 h-4 w-4" />
            )}
            Delete watched ({watchedIds.length})
          </Button>
        ) : null}
      </div>

      {total > 0 ? (
        <div>
          <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-muted">
            <div className="h-full bg-muted-foreground/40" style={{ width: pct(otherUsed) }} />
            <div className="h-full bg-primary" style={{ width: pct(usage.usedBytes) }} />
          </div>
          <div className="mt-2 flex flex-wrap gap-4 text-xs text-muted-foreground">
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-primary" /> MUX
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-muted-foreground/40" /> Other files
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-muted" /> Free
            </span>
          </div>
        </div>
      ) : null}

      {usage.shows.length > 0 ? (
        <ul className="divide-y divide-border rounded-xl border border-border">
          {usage.shows.map((show) => (
            <li key={show.showTitle} className="flex items-center gap-3 px-4 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{show.showTitle}</p>
                <p className="text-xs text-muted-foreground">
                  {show.episodes} episode{show.episodes === 1 ? "" : "s"}
                  {show.watchedEpisodes > 0 ? ` · ${show.watchedEpisodes} watched` : ""}
                </p>
              </div>
              <span className="shrink-0 text-sm tabular-nums text-muted-foreground">
                {formatStorageBytes(show.bytes)}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-8 w-8 shrink-0 p-0"
                title={`Delete all of ${show.showTitle}`}
                aria-label={`Delete all of ${show.showTitle}`}
                disabled={busy !== null}
                onClick={() => {
                  void deleteIds(show.showTitle, show.ids, `all downloads of ${show.showTitle}`);
                }}
              >
                {busy === show.showTitle ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Trash2 className="h-4 w-4" />
                )}
              </Button>
            </li>
          ))}
        </ul>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-muted/40 px-4 py-3">
        <div className="min-w-0">
          <p className="text-sm font-medium">Auto-delete watched episodes</p>
          <p className="text-xs text-muted-foreground">
            Frees space once you've watched an episode you downloaded.
          </p>
        </div>
        <div className="flex items-center gap-3">
          {settings.autoDeleteWatched ? (
            <Select
              value={String(settings.autoDeleteAfterDays)}
              onValueChange={(v) => {
                void saveSettings({ autoDeleteAfterDays: Number(v) });
              }}
            >
              <SelectTrigger className="h-8 w-[150px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {KEEP_DAY_OPTIONS.map((d) => (
                  <SelectItem key={d} value={String(d)}>
                    {d === 0 ? "Right away" : `After ${d} day${d === 1 ? "" : "s"}`}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}
          <Switch
            checked={settings.autoDeleteWatched}
            onCheckedChange={(checked) => {
              void saveSettings({ autoDeleteWatched: checked });
            }}
            aria-label="Auto-delete watched episodes"
          />
        </div>
      </div>
    </section>
  );
}
