import { AlertCircle, Download, FolderOpen, Loader2, Trash2, XCircle } from "lucide-react";
import React, { useEffect, useState } from "react";

import { DownloadLibrary } from "@/renderer/components/download-library";
import { StorageManager } from "@/renderer/components/storage-manager";
import { Badge } from "@/renderer/components/ui/badge";
import { Button } from "@/renderer/components/ui/button";
import { usePendingDownloads } from "@/renderer/lib/download-queue";
import { downloadDisplayTitle, useTitleLanguage } from "@/renderer/lib/title-preferences";
import type { DownloadItem } from "@/shared/download-types";

function formatSeconds(seconds?: number): string {
  if (!seconds || !Number.isFinite(seconds) || seconds <= 0) return "0:00";
  const total = Math.floor(seconds);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function formatBytes(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return "";
  const mb = bytes / (1024 * 1024);
  if (mb < 1000) {
    return `${mb.toFixed(1)} MB`;
  }
  return `${(mb / 1024).toFixed(2)} GB`;
}

export function DownloadsPage() {
  const titleLanguage = useTitleLanguage();
  const pendingDownloads = usePendingDownloads();
  const [downloads, setDownloads] = useState<DownloadItem[]>([]);
  const [loading, setLoading] = useState(true);
  /** Bumped when files are deleted, so the storage view reloads. */
  const [libraryRevision, setLibraryRevision] = useState(0);

  useEffect(() => {
    let cancelled = false;

    void window.download.getDownloads().then((items) => {
      if (!cancelled) {
        setDownloads(items);
        setLoading(false);
      }
    });

    const unsubscribe = window.download.onProgress((updatedItem) => {
      setDownloads((prev) => {
        const index = prev.findIndex((d) => d.id === updatedItem.id);
        if (index >= 0) {
          const next = [...prev];
          next[index] = updatedItem;
          return next;
        }
        return [updatedItem, ...prev];
      });
    });

    // Files deleted by auto-delete or the storage view: reload the list.
    const unsubscribeLibrary = window.download.onLibraryChanged(() => {
      void window.download.getDownloads().then((items) => {
        if (!cancelled) setDownloads(items);
      });
      setLibraryRevision((n) => n + 1);
    });

    return () => {
      cancelled = true;
      unsubscribe();
      unsubscribeLibrary();
    };
  }, []);

  const handleCancel = async (id: string) => {
    await window.download.cancelDownload(id);
  };

  /** Clears failed and cancelled entries only: finished ones are the library. */
  const handleClearFailed = async () => {
    const ids = downloads
      .filter((d) => d.status === "error" || d.status === "cancelled")
      .map((d) => d.id);
    if (ids.length === 0) return;
    await window.download.clearDownloads(ids);
    setDownloads((prev) => prev.filter((d) => !ids.includes(d.id)));
  };

  const handleOpenFolder = async (savePath?: string) => {
    await window.download.openDownloadFolder(savePath);
  };

  const handleRemoveItem = async (id: string) => {
    await window.download.clearDownloads([id]);
    setDownloads((prev) => prev.filter((d) => d.id !== id));
  };

  const activeDownloads = downloads.filter(
    (d) => d.status === "downloading" || d.status === "queued"
  );
  // Queued episodes the downloader doesn't list yet (it lists them once started).
  const waiting = pendingDownloads.filter(
    (p) =>
      !downloads.some(
        (d) =>
          d.showTitle === p.showTitle &&
          d.episodeIndex === p.episodeIndex &&
          d.mode === p.mode &&
          d.status !== "error" &&
          d.status !== "cancelled"
      )
  );
  const completedDownloads = downloads.filter((d) => d.status === "completed");
  const failedDownloads = downloads.filter((d) => d.status === "error" || d.status === "cancelled");

  return (
    <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-6 p-6 md:p-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-4xl font-semibold tracking-tight">Downloads</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Episodes you've saved to watch without internet, plus anything still downloading.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              void handleOpenFolder();
            }}
          >
            <FolderOpen className="mr-2 h-4 w-4" />
            Open Folder
          </Button>

          {failedDownloads.length > 0 ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                void handleClearFailed();
              }}
            >
              <Trash2 className="mr-2 h-4 w-4" />
              Clear failed
            </Button>
          ) : null}
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center p-16 text-muted-foreground">
          <Loader2 className="h-8 w-8 animate-spin" />
        </div>
      ) : downloads.length === 0 && pendingDownloads.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border p-16 text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-muted">
            <Download className="h-7 w-7 text-muted-foreground" />
          </div>
          <h2 className="mt-4 text-lg font-semibold">No downloads yet</h2>
          <p className="mt-1 max-w-sm text-sm text-muted-foreground">
            Click the download button on any episode or inside the video player to save it for
            offline watching.
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-8">
          {/* Active Downloads */}
          {activeDownloads.length + waiting.length > 0 && (
            <section className="flex flex-col gap-3">
              <h2 className="text-lg font-medium">
                In Progress ({activeDownloads.length + waiting.length})
              </h2>
              <div className="flex flex-col gap-3">
                {activeDownloads.map((item) => (
                  <div
                    key={item.id}
                    className="flex flex-col gap-3 rounded-xl border border-border bg-card/60 p-4 backdrop-blur-sm sm:flex-row sm:items-center sm:gap-4"
                  >
                    {item.thumbnail ? (
                      <img
                        src={item.thumbnail}
                        alt=""
                        className="h-16 w-28 rounded-lg object-cover shrink-0 bg-muted"
                      />
                    ) : (
                      <div className="flex h-16 w-28 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                        <Download className="h-6 w-6" />
                      </div>
                    )}

                    <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold truncate">
                          {downloadDisplayTitle(item, titleLanguage)}
                        </span>
                        <Badge variant="secondary" className="text-xs">
                          Episode {item.episodeIndex}
                        </Badge>
                        <Badge variant="outline" className="text-xs uppercase">
                          {item.mode}
                        </Badge>
                        {item.qualityLabel && (
                          <Badge variant="outline" className="text-xs">
                            {item.qualityLabel}
                          </Badge>
                        )}
                      </div>

                      <div className="flex items-center gap-3">
                        <div className="h-2 flex-1 overflow-hidden rounded-full bg-secondary">
                          <div
                            className="h-full bg-primary transition-all duration-300"
                            style={{ width: `${item.progressPercent}%` }}
                          />
                        </div>
                        <span className="text-xs font-mono tabular-nums shrink-0 text-muted-foreground">
                          {item.progressPercent}%
                        </span>
                      </div>

                      <div className="flex items-center justify-between text-xs text-muted-foreground">
                        <span className="truncate">
                          {item.currentSeconds
                            ? `${formatSeconds(item.currentSeconds)}${
                                item.totalSeconds
                                  ? ` / ${formatSeconds(item.totalSeconds)}`
                                  : " processed"
                              }`
                            : item.status === "queued"
                              ? "Waiting in queue..."
                              : "Starting download..."}
                          {item.downloadedBytes ? ` · ${formatBytes(item.downloadedBytes)}` : ""}
                        </span>
                        {item.speed && <span className="font-mono shrink-0">{item.speed}</span>}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 sm:shrink-0">
                      <Button
                        type="button"
                        variant="destructive"
                        size="sm"
                        onClick={() => {
                          void handleCancel(item.id);
                        }}
                      >
                        Cancel
                      </Button>
                    </div>
                  </div>
                ))}
                {/* Picked for download, waiting for their turn to look up the stream. */}
                {waiting.map((item) => (
                  <div
                    key={item.key}
                    className="flex items-center gap-4 rounded-xl border border-dashed border-border bg-card/40 p-4"
                  >
                    {item.thumbnail ? (
                      <img
                        src={item.thumbnail}
                        alt=""
                        className="h-16 w-28 shrink-0 rounded-lg bg-muted object-cover opacity-70"
                      />
                    ) : (
                      <div className="flex h-16 w-28 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                        <Download className="h-6 w-6" />
                      </div>
                    )}
                    <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate font-semibold">
                          {downloadDisplayTitle(item, titleLanguage)}
                        </span>
                        <Badge variant="secondary" className="text-xs">
                          Episode {item.episodeIndex}
                        </Badge>
                        <Badge variant="outline" className="text-xs uppercase">
                          {item.mode}
                        </Badge>
                      </div>
                      <span className="text-xs text-muted-foreground">Waiting...</span>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          <StorageManager refreshKey={libraryRevision + completedDownloads.length} />

          {/* Finished downloads: the offline library, grouped by title. */}
          {completedDownloads.length > 0 && (
            <DownloadLibrary
              items={completedDownloads}
              onRemove={(id) => {
                void handleRemoveItem(id);
              }}
            />
          )}

          {/* Failed / Cancelled Downloads */}
          {failedDownloads.length > 0 && (
            <section className="flex flex-col gap-3">
              <h2 className="text-lg font-medium text-muted-foreground">
                Failed or Cancelled ({failedDownloads.length})
              </h2>
              <div className="flex flex-col gap-3">
                {failedDownloads.map((item) => (
                  <div
                    key={item.id}
                    className="flex flex-col gap-3 rounded-xl border border-destructive/20 bg-destructive/5 p-4 sm:flex-row sm:items-center sm:gap-4"
                  >
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-destructive/10 text-destructive">
                      {item.status === "cancelled" ? (
                        <XCircle className="h-5 w-5" />
                      ) : (
                        <AlertCircle className="h-5 w-5" />
                      )}
                    </div>

                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold truncate">
                          {downloadDisplayTitle(item, titleLanguage)}
                        </span>
                        <Badge variant="secondary" className="text-xs">
                          Episode {item.episodeIndex}
                        </Badge>
                        <Badge variant="outline" className="text-xs">
                          {item.status}
                        </Badge>
                      </div>
                      {item.error && (
                        <p className="text-xs text-destructive truncate">{item.error}</p>
                      )}
                    </div>

                    <div className="flex items-center gap-2 sm:shrink-0">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 text-muted-foreground hover:text-destructive"
                        onClick={() => {
                          void handleRemoveItem(item.id);
                        }}
                        title="Remove from list"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
