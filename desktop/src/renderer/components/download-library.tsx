import { ArrowLeft, FolderOpen, Library, ListVideo, Play, Trash2 } from "lucide-react";
import React, { useMemo, useState } from "react";

import { FallbackImage } from "@/renderer/components/fallback-image";
import { cn } from "@/renderer/lib/utils";
import type { DownloadItem } from "@/shared/download-types";

interface ShowGroup {
  title: string;
  cover: string | null;
  episodes: DownloadItem[];
  bytes: number;
  latest: number;
}

function formatSize(bytes: number): string {
  if (!bytes) return "";
  const mb = bytes / (1024 * 1024);
  return mb < 1000 ? `${Math.round(mb)} MB` : `${(mb / 1024).toFixed(1)} GB`;
}

/** Groups finished downloads by show, newest activity first. */
function groupByShow(items: DownloadItem[]): ShowGroup[] {
  const map = new Map<string, ShowGroup>();
  for (const item of items) {
    const group =
      map.get(item.showTitle) ??
      ({ title: item.showTitle, cover: null, episodes: [], bytes: 0, latest: 0 } as ShowGroup);
    group.episodes.push(item);
    group.bytes += item.downloadedBytes ?? 0;
    group.cover ??= item.thumbnail ?? null;
    group.latest = Math.max(group.latest, item.completedAt ?? item.createdAt);
    map.set(item.showTitle, group);
  }
  for (const g of map.values()) {
    g.episodes.sort((a, b) => a.episodeIndex - b.episodeIndex || a.mode.localeCompare(b.mode));
  }
  return [...map.values()].sort((a, b) => b.latest - a.latest);
}

function EpisodeRow({
  item,
  showTitle,
  onPlay,
  onReveal,
  onRemove,
}: {
  item: DownloadItem;
  showTitle: boolean;
  onPlay: () => void;
  onReveal: () => void;
  onRemove: () => void;
}) {
  return (
    <li className="group flex items-center gap-3 rounded-xl p-2 transition-colors hover:bg-foreground/[0.05]">
      <button
        type="button"
        onClick={onPlay}
        aria-label={`Play ${item.showTitle} episode ${item.episodeIndex}`}
        className="relative aspect-video w-32 shrink-0 overflow-hidden rounded-lg bg-muted ring-1 ring-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <FallbackImage
          sources={[item.thumbnail]}
          loading="lazy"
          className="h-full w-full object-cover"
        />
        <span className="absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 transition-opacity group-hover:opacity-100">
          <Play className="h-5 w-5 fill-white text-white" />
        </span>
      </button>
      <div className="min-w-0 flex-1">
        {showTitle ? (
          <p className="truncate text-xs text-muted-foreground">{item.showTitle}</p>
        ) : null}
        <p className="text-sm font-medium">Episode {item.episodeIndex}</p>
        <p className="text-xs text-muted-foreground">
          {[
            item.mode === "dub" ? "Dub" : "Sub",
            item.qualityLabel,
            formatSize(item.downloadedBytes ?? 0),
          ]
            .filter(Boolean)
            .join(", ")}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          onClick={onPlay}
          className="flex items-center gap-1.5 rounded-full bg-foreground px-3 py-1.5 text-xs font-semibold text-background transition-opacity hover:opacity-90"
        >
          <Play className="h-3 w-3 fill-current" />
          Play
        </button>
        <button
          type="button"
          onClick={onReveal}
          aria-label="Show file in folder"
          title="Show file in folder"
          className="flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        >
          <FolderOpen className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={onRemove}
          aria-label="Remove from library"
          title="Remove from library (keeps the file)"
          className="flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      </div>
    </li>
  );
}

/**
 * Downloaded episodes as a library: show cards (Titles) or a flat list (All episodes).
 * Plays files in the system video player, which decodes far more efficiently than
 * the app's web player (battery friendly, works offline).
 */
export function DownloadLibrary({
  items,
  onRemove,
}: {
  items: DownloadItem[];
  onRemove: (id: string) => void;
}) {
  const [view, setView] = useState<"titles" | "all">("titles");
  const [openShow, setOpenShow] = useState<string | null>(null);
  const [missing, setMissing] = useState<string | null>(null);
  const groups = useMemo(() => groupByShow(items), [items]);
  const allEpisodes = useMemo(
    () =>
      [...items].sort((a, b) => (b.completedAt ?? b.createdAt) - (a.completedAt ?? a.createdAt)),
    [items]
  );
  const selected = groups.find((g) => g.title === openShow) ?? null;

  const play = async (item: DownloadItem) => {
    const ok = await window.download.openDownloadFile(item.savePath);
    setMissing(
      ok
        ? null
        : `"${item.fileName}" was moved or deleted. Remove it from the library or download it again.`
    );
  };
  const reveal = (item: DownloadItem): void => {
    void window.download.openDownloadFolder(item.savePath);
  };
  const totalBytes = items.reduce((n, i) => n + (i.downloadedBytes ?? 0), 0);

  const rows = (list: DownloadItem[], withTitle: boolean) => (
    <ul className="flex flex-col gap-1">
      {list.map((item) => (
        <EpisodeRow
          key={item.id}
          item={item}
          showTitle={withTitle}
          onPlay={() => void play(item)}
          onReveal={() => reveal(item)}
          onRemove={() => onRemove(item.id)}
        />
      ))}
    </ul>
  );

  return (
    <section className="flex flex-col gap-4" aria-label="Downloaded episodes">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {selected ? (
          <button
            type="button"
            onClick={() => setOpenShow(null)}
            className="flex items-center gap-2 rounded-full py-1 pr-3 text-sm text-muted-foreground transition-colors hover:text-foreground"
          >
            <ArrowLeft className="h-4 w-4" />
            All titles
          </button>
        ) : (
          <div>
            <h2 className="text-lg font-semibold">Library</h2>
            <p className="text-xs text-muted-foreground">
              {groups.length} title{groups.length === 1 ? "" : "s"}, {items.length} episode
              {items.length === 1 ? "" : "s"}
              {totalBytes ? `, ${formatSize(totalBytes)}` : ""}
            </p>
          </div>
        )}
        {!selected ? (
          <div
            role="tablist"
            aria-label="Library view"
            className="flex rounded-full border border-border p-0.5 text-sm"
          >
            {(
              [
                ["titles", "Titles", Library],
                ["all", "All episodes", ListVideo],
              ] as const
            ).map(([key, label, Icon]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={view === key}
                onClick={() => setView(key)}
                className={cn(
                  "flex items-center gap-1.5 rounded-full px-3 py-1 transition-colors",
                  view === key
                    ? "bg-foreground text-background"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      {missing ? (
        <p
          role="alert"
          className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
        >
          {missing}
        </p>
      ) : null}

      {selected ? (
        <div className="flex flex-col gap-4">
          <div className="flex items-end gap-4">
            <span className="h-28 w-20 shrink-0 overflow-hidden rounded-xl bg-muted ring-1 ring-border">
              <FallbackImage sources={[selected.cover]} className="h-full w-full object-cover" />
            </span>
            <div className="min-w-0">
              <h3 className="text-2xl font-semibold leading-tight">{selected.title}</h3>
              <p className="mt-1 text-sm text-muted-foreground">
                {selected.episodes.length} downloaded episode
                {selected.episodes.length === 1 ? "" : "s"}
                {selected.bytes ? `, ${formatSize(selected.bytes)}` : ""}
              </p>
            </div>
          </div>
          {rows(selected.episodes, false)}
        </div>
      ) : view === "titles" ? (
        <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
          {groups.map((g) => (
            <li key={g.title}>
              <button
                type="button"
                onClick={() => setOpenShow(g.title)}
                className="group w-full text-left focus-visible:outline-none"
              >
                <span className="relative block aspect-video overflow-hidden rounded-xl bg-muted ring-1 ring-border transition-[box-shadow] group-hover:ring-2 group-hover:ring-foreground/40 group-focus-visible:ring-2 group-focus-visible:ring-primary">
                  <FallbackImage
                    sources={[g.cover]}
                    loading="lazy"
                    className="h-full w-full object-cover"
                  />
                  <span className="absolute bottom-2 right-2 rounded-md bg-black/75 px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-white">
                    {g.episodes.length} ep
                  </span>
                </span>
                <span className="mt-2 line-clamp-2 text-sm font-medium leading-snug group-hover:text-primary">
                  {g.title}
                </span>
                <span className="text-xs text-muted-foreground">{formatSize(g.bytes)}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        rows(allEpisodes, true)
      )}
    </section>
  );
}
