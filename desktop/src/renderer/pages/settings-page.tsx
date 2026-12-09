import { FolderOpen } from "lucide-react";
import React, { useCallback, useEffect, useMemo, useState } from "react";

import { AniListConnectDialog } from "@/renderer/components/anilist-connect-dialog";
import { MalIntegration } from "@/renderer/components/mal-integration";
import { ProfilesSection } from "@/renderer/components/profiles-section";
import { ThemePicker } from "@/renderer/components/theme-picker";
import { Button } from "@/renderer/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/renderer/components/ui/select";
import { Switch } from "@/renderer/components/ui/switch";
import { UpdateSettingsSection } from "@/renderer/components/update-prompt";
import { useNotifications } from "@/renderer/hooks/use-notifications";
import { useOffline } from "@/renderer/hooks/use-offline";
import { loadIncognito, setIncognito, useIncognito } from "@/renderer/lib/incognito";
import { WATCHED_PERCENT_OPTIONS, usePlayerPreferences } from "@/renderer/lib/player-preferences";
import {
  SUBTITLE_BACKGROUNDS,
  SUBTITLE_COLORS,
  SUBTITLE_SIZES,
  subtitleCueStyle,
  useSubtitlePreferences,
} from "@/renderer/lib/subtitle-preferences";
import {
  TITLE_LANGUAGE_OPTIONS,
  availableTitleLanguages,
  updateTitlePreferences,
  useTitleLanguage,
} from "@/renderer/lib/title-preferences";
import { cn } from "@/renderer/lib/utils";
import type { NotificationSettings } from "@/shared/notification-types";
import {
  STREAM_PROVIDER_LABELS,
  getEnabledStreamProviders,
  isStreamProviderName,
} from "@/shared/stream-providers";
import type { AniListIntegrationStatus, AppProcessMetric, StreamProvider } from "@/shared/types";
import { isTitleLanguage } from "@/shared/utils/title";

/**
 * Live memory and CPU per Electron process. Polls every 2s only while it's on
 * screen (Settings open), so it costs nothing elsewhere.
 */
function PerformancePanel() {
  const [metrics, setMetrics] = useState<AppProcessMetric[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = () => {
      void window.app
        .getProcessMetrics()
        .then((m) => {
          if (!cancelled) setMetrics(m);
        })
        .catch(() => {
          if (!cancelled) setMetrics([]);
        });
    };
    load();
    const timer = setInterval(load, 2000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  const total = metrics?.reduce((sum, m) => sum + m.memoryMb, 0) ?? 0;
  const rows = [...(metrics ?? [])].sort((a, b) => b.memoryMb - a.memoryMb);
  const max = rows[0]?.memoryMb ?? 1;

  return (
    <section className="rounded-xl border border-border p-5 flex flex-col gap-4">
      <div className="flex items-end justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <h2 className="text-sm font-medium">Performance</h2>
          <p className="text-sm text-muted-foreground">
            Memory and CPU used by each part of MUX right now. Updates every 2 seconds.
          </p>
        </div>
        <p className="shrink-0 text-right">
          <span className="block text-2xl font-semibold tabular-nums">
            {metrics ? `${total} MB` : "..."}
          </span>
          <span className="text-xs text-muted-foreground">total memory</span>
        </p>
      </div>
      {rows.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {rows.map((m) => (
            <li
              key={m.pid}
              className="grid grid-cols-[minmax(0,1fr)_5rem_4rem] items-center gap-3 text-sm"
            >
              <span className="min-w-0">
                <span className="block truncate">{m.label}</span>
                {/* Bar relative to the largest process, for a quick comparison. */}
                <span className="mt-1 block h-1 overflow-hidden rounded-full bg-muted">
                  <span
                    className="block h-full rounded-full bg-primary/70 transition-[width] duration-500"
                    style={{ width: `${Math.max(2, (m.memoryMb / max) * 100)}%` }}
                  />
                </span>
              </span>
              <span className="text-right tabular-nums">{m.memoryMb} MB</span>
              <span className="text-right tabular-nums text-muted-foreground">
                {m.cpuPercent}% CPU
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

/** Offline mode / battery saver toggle (on screen only when the network is down). */
function SubtitleSettingsSection() {
  const [subs, updateSubs] = useSubtitlePreferences();
  const cue = subtitleCueStyle(subs);
  const segmented = <T extends string>(
    options: Array<{ id: T; label: string }>,
    value: T,
    onChange: (v: T) => void
  ) => (
    <div className="flex rounded-lg border border-border p-0.5">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          aria-pressed={value === o.id}
          onClick={() => onChange(o.id)}
          className={cn(
            "rounded-md px-3 py-1 text-xs transition-colors",
            value === o.id
              ? "bg-foreground text-background"
              : "text-muted-foreground hover:text-foreground"
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );

  return (
    <section className="rounded-xl border border-border p-5 flex flex-col gap-4">
      <div className="space-y-1 min-w-0">
        <h2 className="text-sm font-medium">Subtitles</h2>
        <p className="text-sm text-muted-foreground">
          How subtitles look in the player. Timing can be adjusted per show from the player (the Aa
          button).
        </p>
      </div>
      {/* Live preview on a dark frame, like the player. */}
      <div className="flex h-24 items-end justify-center rounded-lg bg-gradient-to-b from-zinc-700 to-zinc-900 p-3">
        <span
          className="rounded px-1.5"
          style={{
            color: cue.color,
            background: cue.background,
            textShadow: cue.textShadow,
            fontSize:
              subs.size === "small"
                ? 14
                : subs.size === "medium"
                  ? 17
                  : subs.size === "large"
                    ? 21
                    : 25,
          }}
        >
          One more episode. We won&apos;t tell.
        </span>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm">Size</p>
        {segmented(SUBTITLE_SIZES, subs.size, (size) => updateSubs({ size }))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm">Colour</p>
        <div className="flex gap-2">
          {SUBTITLE_COLORS.map((c) => (
            <button
              key={c.id}
              type="button"
              title={c.label}
              aria-label={c.label}
              aria-pressed={subs.color === c.id}
              onClick={() => updateSubs({ color: c.id })}
              className={cn(
                "h-7 w-7 rounded-full border-2 transition-transform",
                subs.color === c.id ? "scale-110 border-foreground" : "border-border"
              )}
              style={{ backgroundColor: c.css }}
            />
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm">Background</p>
        {segmented(SUBTITLE_BACKGROUNDS, subs.background, (background) =>
          updateSubs({ background })
        )}
      </div>
    </section>
  );
}

function OfflineModeSection() {
  const { offlineMode, setOfflineMode } = useOffline();
  return (
    <section
      id="offline-mode"
      className="flex scroll-mt-16 flex-col gap-4 rounded-xl border border-border p-5 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="min-w-0 space-y-1">
        <h2 className="text-sm font-medium">Offline mode</h2>
        <p className="text-sm text-muted-foreground">
          Shows only your downloads and saves battery: no network activity, update checks, or
          animations. You can also turn it on from the screen that appears when you lose connection.
        </p>
      </div>
      <Switch
        checked={offlineMode}
        onCheckedChange={setOfflineMode}
        aria-label="Offline mode"
        className="shrink-0"
      />
    </section>
  );
}

/** Notifications: desktop alerts, AniList list, and the shows the user follows. */
function NotificationSettingsSection() {
  const { follows } = useNotifications();
  const [settings, setSettings] = useState<NotificationSettings | null>(null);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void window.notifications.getSettings().then((s) => {
      if (!cancelled) setSettings(s);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const update = (patch: Partial<NotificationSettings>) => {
    setSettings((prev) => (prev ? { ...prev, ...patch } : prev));
    void window.notifications.setSettings(patch).then(setSettings);
  };

  return (
    <section
      id="notifications"
      className="rounded-xl border border-border p-5 flex flex-col gap-5 scroll-mt-16"
    >
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <h2 className="text-sm font-medium">Notifications</h2>
          <p className="text-sm text-muted-foreground">
            MUX checks every 30 minutes while it&apos;s open. New episodes appear under the bell in
            the titlebar.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={checking}
          onClick={() => {
            setChecking(true);
            void window.notifications.checkNow().finally(() => setChecking(false));
          }}
          className="shrink-0"
        >
          {checking ? "Checking..." : "Check now"}
        </Button>
      </div>

      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="text-sm">Desktop notifications</p>
          <p className="text-xs text-muted-foreground">Also show a system notification.</p>
        </div>
        <Switch
          checked={settings?.desktop ?? false}
          disabled={!settings}
          onCheckedChange={(checked) => update({ desktop: checked })}
          aria-label="Desktop notifications"
        />
      </div>
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="text-sm">Include my AniList Watching list</p>
          <p className="text-xs text-muted-foreground">Requires AniList to be connected.</p>
        </div>
        <Switch
          checked={settings?.anilistWatching ?? false}
          disabled={!settings}
          onCheckedChange={(checked) => update({ anilistWatching: checked })}
          aria-label="Include my AniList Watching list"
        />
      </div>

      <div className="flex flex-col gap-2">
        <p className="text-sm">
          Following <span className="text-muted-foreground tabular-nums">({follows.length})</span>
        </p>
        {follows.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            You aren&apos;t following any shows. Press Follow on an airing show&apos;s page.
          </p>
        ) : (
          <ul className="flex flex-col gap-1">
            {follows.map((f) => (
              <li
                key={f.anilistId}
                className="flex items-center gap-3 rounded-lg p-1.5 hover:bg-accent/50"
              >
                <span className="h-12 w-9 shrink-0 overflow-hidden rounded-md bg-muted">
                  {f.coverUrl ? (
                    <img
                      src={f.coverUrl}
                      alt=""
                      loading="lazy"
                      className="h-full w-full object-cover"
                    />
                  ) : null}
                </span>
                <span className="min-w-0 flex-1 truncate text-sm">{f.title}</span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => void window.notifications.unfollow(f.anilistId)}
                  className="shrink-0 text-muted-foreground hover:text-foreground"
                >
                  Unfollow
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

export function SettingsPage() {
  const isDevelopment = process.env.NODE_ENV !== "production";
  const [watchHistoryLoading, setWatchHistoryLoading] = useState(true);
  const [hasWatchHistory, setHasWatchHistory] = useState(false);
  const [clearHistoryBusy, setClearHistoryBusy] = useState(false);
  const [anilistStatus, setAnilistStatus] = useState<AniListIntegrationStatus | null>(null);
  const [anilistStatusLoading, setAnilistStatusLoading] = useState(true);
  const [anilistConnectOpen, setAnilistConnectOpen] = useState(false);
  const [anilistDisconnectBusy, setAnilistDisconnectBusy] = useState(false);
  const [anilistError, setAnilistError] = useState<string | null>(null);
  const enabledStreamProviders = getEnabledStreamProviders();
  const [activeStreamProvider, setActiveStreamProvider] = useState<StreamProvider>(
    enabledStreamProviders[0] ?? "allanime"
  );
  const [streamProviderLoading, setStreamProviderLoading] = useState(true);
  const [streamProviderBusy, setStreamProviderBusy] = useState(false);
  const [openLogsBusy, setOpenLogsBusy] = useState(false);
  const [openLogsError, setOpenLogsError] = useState<string | null>(null);
  const incognitoEnabled = useIncognito();
  const [incognitoBusy, setIncognitoBusy] = useState(false);
  const [playerPrefs, updatePlayerPrefs] = usePlayerPreferences();
  const titleLanguage = useTitleLanguage();
  // Titles come from AniList whenever a show has an AniList id, so every language is
  // normally offered; the list is still driven by the helper (AniList + active source).
  // A saved language that isn't offered stays selected; display falls back per title.
  const titleLanguageChoices = useMemo(() => {
    const choices = availableTitleLanguages(activeStreamProvider);
    return choices.includes(titleLanguage) ? choices : [...choices, titleLanguage];
  }, [activeStreamProvider, titleLanguage]);

  const [downloadSettings, setDownloadSettings] = useState<{
    defaultDirectory: string;
    askLocation: boolean;
  } | null>(null);
  const [downloadSettingsBusy, setDownloadSettingsBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void window.download.getSettings().then((s) => {
      if (!cancelled) {
        setDownloadSettings(s);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    void window.streamProvider
      .getActiveProvider()
      .then((provider) => {
        if (!cancelled) {
          setActiveStreamProvider(provider);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setStreamProviderLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    void loadIncognito();
  }, []);

  useEffect(() => {
    let cancelled = false;
    setWatchHistoryLoading(true);
    void window.recentlyWatched
      .read()
      .then((entries) => {
        if (!cancelled) {
          setHasWatchHistory(entries.length > 0);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setWatchHistoryLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const refreshAnilistStatus = useCallback(async () => {
    setAnilistStatusLoading(true);
    try {
      const s = await window.anilist.getStatus();
      setAnilistStatus(s);
      setAnilistError(null);
    } finally {
      setAnilistStatusLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isDevelopment) {
      setAnilistStatusLoading(false);
      return;
    }

    void refreshAnilistStatus();
  }, [isDevelopment, refreshAnilistStatus]);

  const onAnilistDisconnect = useCallback(async () => {
    setAnilistDisconnectBusy(true);
    setAnilistError(null);
    try {
      await window.anilist.disconnect();
      await refreshAnilistStatus();
    } finally {
      setAnilistDisconnectBusy(false);
    }
  }, [refreshAnilistStatus]);

  const onClearWatchHistory = useCallback(async () => {
    setClearHistoryBusy(true);
    try {
      await window.recentlyWatched.clear();
      setHasWatchHistory(false);
    } finally {
      setClearHistoryBusy(false);
    }
  }, []);

  const [historyTransferBusy, setHistoryTransferBusy] = useState(false);
  const [historyTransferMessage, setHistoryTransferMessage] = useState<string | null>(null);

  const onExportWatchHistory = useCallback(async () => {
    setHistoryTransferBusy(true);
    try {
      const result = await window.recentlyWatched.exportToFile();
      if (result.status === "ok") {
        setHistoryTransferMessage(`Exported ${result.count} entries to ${result.filePath}`);
      } else if (result.status === "error") {
        setHistoryTransferMessage(`Export failed: ${result.message}`);
      }
    } finally {
      setHistoryTransferBusy(false);
    }
  }, []);

  const onImportWatchHistory = useCallback(async () => {
    setHistoryTransferBusy(true);
    try {
      const result = await window.recentlyWatched.importFromFile();
      if (result.status === "ok") {
        setHistoryTransferMessage(`Imported ${result.count} entries.`);
        if (result.count > 0) setHasWatchHistory(true);
      } else if (result.status === "error") {
        setHistoryTransferMessage(`Import failed: ${result.message}`);
      }
    } finally {
      setHistoryTransferBusy(false);
    }
  }, []);

  const onStreamProviderChange = useCallback(async (provider: StreamProvider) => {
    setStreamProviderBusy(true);
    try {
      const next = await window.streamProvider.setActiveProvider(provider);
      setActiveStreamProvider(next);
    } finally {
      setStreamProviderBusy(false);
    }
  }, []);

  const onIncognitoChange = useCallback(async (enabled: boolean) => {
    setIncognitoBusy(true);
    try {
      await setIncognito(enabled);
    } finally {
      setIncognitoBusy(false);
    }
  }, []);

  const onOpenLogsDirectory = useCallback(async () => {
    setOpenLogsBusy(true);
    setOpenLogsError(null);
    try {
      await window.app.openLogsDirectory();
    } catch (error) {
      setOpenLogsError(error instanceof Error ? error.message : "Could not open log directory.");
    } finally {
      setOpenLogsBusy(false);
    }
  }, []);

  const onChangeDownloadDirectory = useCallback(async () => {
    setDownloadSettingsBusy(true);
    try {
      const chosen = await window.download.selectDirectory();
      if (chosen) {
        setDownloadSettings((prev) => (prev ? { ...prev, defaultDirectory: chosen } : null));
      }
    } finally {
      setDownloadSettingsBusy(false);
    }
  }, []);

  const onToggleAskLocation = useCallback(async (ask: boolean) => {
    const updated = await window.download.setSettings({ askLocation: ask });
    setDownloadSettings(updated);
  }, []);

  const onOpenDownloadFolder = useCallback(async () => {
    await window.download.openDownloadFolder();
  }, []);

  return (
    <div className="w-full max-w-[1600px] mx-auto flex flex-col gap-6 p-6 md:p-8">
      <h1 className="text-4xl font-semibold tracking-tight">Settings</h1>

      <UpdateSettingsSection />

      <section className="rounded-xl border border-border p-5 flex flex-col gap-6">
        <div className="space-y-1 min-w-0">
          <h2 className="text-sm font-medium">Integrations</h2>
          <p className="text-sm text-muted-foreground">
            Connect to third-party services to keep track of your watch list, bookmarks, and more.
          </p>
        </div>

        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="space-y-1 min-w-0 max-w-xl">
            <h3 className="text-sm font-medium">AniList</h3>
            {anilistError && (
              <p className="text-sm text-destructive" role="alert">
                {anilistError}
              </p>
            )}
            <p className="text-sm text-muted-foreground">
              {anilistStatusLoading
                ? "…"
                : anilistStatus?.connected && anilistStatus.username
                  ? `Signed in as ${anilistStatus.username}.`
                  : "Not connected."}
            </p>
          </div>
          <div className="flex flex-col gap-2 sm:items-end sm:shrink-0 w-full sm:w-auto">
            <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
              {/* One action at a time: Connect when signed out, Disconnect when signed in. */}
              {anilistStatus?.connected ? (
                <Button
                  type="button"
                  variant="outline"
                  className="w-full sm:w-auto"
                  disabled={anilistStatusLoading || anilistDisconnectBusy}
                  onClick={() => {
                    void onAnilistDisconnect();
                  }}
                >
                  {anilistDisconnectBusy ? "Disconnecting…" : "Disconnect"}
                </Button>
              ) : (
                <Button
                  type="button"
                  className="w-full sm:w-auto"
                  disabled={anilistStatusLoading}
                  onClick={() => {
                    setAnilistConnectOpen(true);
                  }}
                >
                  Connect
                </Button>
              )}
            </div>
          </div>
        </div>

        <MalIntegration />

        <AniListConnectDialog
          open={anilistConnectOpen}
          onOpenChange={setAnilistConnectOpen}
          onConnected={() => {
            void refreshAnilistStatus();
          }}
        />
      </section>

      <section className="rounded-xl border border-border p-5 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1 min-w-0">
          <h2 className="text-sm font-medium">Incognito mode</h2>
          <p className="text-sm text-muted-foreground">
            When on, watching doesn't update your history, Continue watching, or AniList progress,
            and MUX switches to the light theme so you can tell.
          </p>
        </div>
        <Switch
          checked={incognitoEnabled}
          disabled={incognitoBusy}
          onCheckedChange={(checked) => {
            void onIncognitoChange(checked);
          }}
          aria-label="Incognito mode"
          className="sm:shrink-0"
        />
      </section>

      <section className="rounded-xl border border-border p-5 flex flex-col gap-4">
        <div className="space-y-1 min-w-0">
          <h2 className="text-sm font-medium">Playback</h2>
          <p className="text-sm text-muted-foreground">
            Applies to every show. You can also change these from the player.
          </p>
        </div>
        {(
          [
            {
              key: "autoSkipIntro",
              label: "Skip intros automatically",
              hint: "Also skips recaps. Only works when timestamps are known for the episode.",
            },
            {
              key: "autoSkipOutro",
              label: "Skip outros automatically",
              hint: "Jumps past the ending song.",
            },
            {
              key: "autoplayNext",
              label: "Play next episode automatically",
              hint: "Starts after a 5 second countdown you can cancel.",
            },
            {
              key: "autoSwitchSource",
              label: "Switch source when a stream fails",
              hint: "Tries the other streaming providers before showing an error.",
            },
          ] as const
        ).map((row) => (
          <div key={row.key} className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-sm">{row.label}</p>
              <p className="text-xs text-muted-foreground">{row.hint}</p>
            </div>
            <Switch
              checked={playerPrefs[row.key]}
              onCheckedChange={(checked) => {
                updatePlayerPrefs({ [row.key]: checked });
              }}
              aria-label={row.label}
              className="shrink-0"
            />
          </div>
        ))}
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-sm">Count an episode as watched at</p>
            <p className="text-xs text-muted-foreground">
              Updates your history and AniList progress, and marks downloads as watched.
            </p>
          </div>
          <Select
            value={String(playerPrefs.watchedPercent)}
            onValueChange={(value) => updatePlayerPrefs({ watchedPercent: Number(value) })}
          >
            <SelectTrigger className="h-9 w-[96px] shrink-0" aria-label="Watched threshold">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {WATCHED_PERCENT_OPTIONS.map((pct) => (
                <SelectItem key={pct} value={String(pct)}>
                  {pct}%
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </section>

      <ProfilesSection />

      <SubtitleSettingsSection />

      <OfflineModeSection />

      <NotificationSettingsSection />

      <section className="rounded-xl border border-border p-5 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1 min-w-0">
          <h2 className="text-sm font-medium">Watch history</h2>
          <p className="text-sm text-muted-foreground">
            Back up, restore, or clear saved playback progress for Continue watching on this device.
          </p>
          {historyTransferMessage ? (
            <p className="text-xs text-muted-foreground">{historyTransferMessage}</p>
          ) : null}
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:shrink-0">
          <Button
            type="button"
            variant="outline"
            className="w-full sm:w-auto"
            disabled={watchHistoryLoading || !hasWatchHistory || historyTransferBusy}
            onClick={() => {
              void onExportWatchHistory();
            }}
          >
            Export
          </Button>
          <Button
            type="button"
            variant="outline"
            className="w-full sm:w-auto"
            disabled={watchHistoryLoading || historyTransferBusy}
            onClick={() => {
              void onImportWatchHistory();
            }}
          >
            Import
          </Button>
          <Button
            type="button"
            variant="outline"
            className="w-full sm:w-auto text-destructive hover:text-destructive border-destructive/40 hover:bg-destructive/10"
            disabled={watchHistoryLoading || !hasWatchHistory || clearHistoryBusy}
            onClick={() => {
              void onClearWatchHistory();
            }}
          >
            Clear history
          </Button>
        </div>
      </section>

      <section className="rounded-xl border border-border p-5 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1 min-w-0">
          <h2 className="text-sm font-medium">Streaming provider</h2>
          <p className="text-sm text-muted-foreground">
            Choose which upstream source is used for search, episodes, and playback.
          </p>
        </div>
        <Select
          value={activeStreamProvider}
          onValueChange={(value) => {
            if (isStreamProviderName(value)) {
              void onStreamProviderChange(value);
            }
          }}
          disabled={
            streamProviderLoading || streamProviderBusy || enabledStreamProviders.length === 0
          }
        >
          <SelectTrigger className="sm:shrink-0 w-full sm:w-[220px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {enabledStreamProviders.map((provider) => (
              <SelectItem key={provider} value={provider}>
                {STREAM_PROVIDER_LABELS[provider]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </section>

      <section className="rounded-xl border border-border p-5 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1 min-w-0">
          <h2 className="text-sm font-medium">Theme</h2>
          <p className="text-sm text-muted-foreground">
            {incognitoEnabled
              ? "Light while incognito is on. Your choice applies again when you turn it off."
              : "Light, dark, or match your system."}
          </p>
        </div>
        <ThemePicker className="sm:shrink-0" />
      </section>

      <section className="rounded-xl border border-border p-5 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1 min-w-0">
          <h2 className="text-sm font-medium">Title language</h2>
          <p id="title-language-help" className="text-xs text-muted-foreground">
            How anime titles are shown across MUX. If a title isn&apos;t available in your chosen
            language, MUX shows the next best one.
          </p>
        </div>
        <Select
          value={titleLanguage}
          onValueChange={(value) => {
            if (isTitleLanguage(value)) updateTitlePreferences({ titleLanguage: value });
          }}
        >
          <SelectTrigger
            className="h-9 w-full sm:w-[220px] sm:shrink-0"
            aria-label="Title language"
            aria-describedby="title-language-help"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {titleLanguageChoices.map((language) => (
              <SelectItem
                key={language}
                value={language}
                aria-label={`${TITLE_LANGUAGE_OPTIONS[language].label}, ${TITLE_LANGUAGE_OPTIONS[language].example}`}
              >
                <span>{TITLE_LANGUAGE_OPTIONS[language].label}</span>{" "}
                <span
                  lang={language === "native" ? "ja" : undefined}
                  className="text-xs text-muted-foreground"
                >
                  {TITLE_LANGUAGE_OPTIONS[language].example}
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </section>

      <section className="rounded-xl border border-border p-5 flex flex-col gap-5">
        <div className="space-y-1 min-w-0">
          <h2 className="text-sm font-medium">Downloads</h2>
          <p className="text-sm text-muted-foreground">
            Configure where offline episodes are saved.
          </p>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-0.5 min-w-0 max-w-xl">
            <span className="text-sm font-medium">Download folder</span>
            <p className="text-xs text-muted-foreground font-mono truncate">
              {downloadSettings?.defaultDirectory || "Loading..."}
            </p>
          </div>
          <div className="flex items-center gap-2 sm:shrink-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={downloadSettingsBusy || !downloadSettings}
              onClick={() => {
                void onChangeDownloadDirectory();
              }}
            >
              Change Folder
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={!downloadSettings}
              onClick={() => {
                void onOpenDownloadFolder();
              }}
              title="Open download folder"
            >
              <FolderOpen className="h-4 w-4 mr-1.5" />
              Open
            </Button>
          </div>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-t border-border pt-4">
          <div className="space-y-0.5 min-w-0 max-w-xl">
            <span className="text-sm font-medium">Ask where to save each download</span>
            <p className="text-xs text-muted-foreground">
              Always show the save dialog before downloading an episode.
            </p>
          </div>
          <Switch
            checked={downloadSettings?.askLocation ?? false}
            onCheckedChange={(checked) => {
              void onToggleAskLocation(checked);
            }}
            disabled={!downloadSettings}
          />
        </div>
      </section>

      <PerformancePanel />

      <section className="rounded-xl border border-border p-5 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1 min-w-0">
          <h2 className="text-sm font-medium">Logs</h2>
          <p className="text-sm text-muted-foreground">
            Open the local log folder to share when reporting issues. Logs older than 30 days are
            removed automatically.
          </p>
          {openLogsError && (
            <p className="text-sm text-destructive" role="alert">
              {openLogsError}
            </p>
          )}
        </div>
        <Button
          type="button"
          variant="outline"
          className="sm:shrink-0 w-full sm:w-auto"
          disabled={openLogsBusy}
          onClick={() => {
            void onOpenLogsDirectory();
          }}
        >
          {openLogsBusy ? "Opening…" : "Open"}
        </Button>
      </section>
    </div>
  );
}
