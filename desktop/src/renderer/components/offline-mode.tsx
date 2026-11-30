import { BatteryCharging, Download, Settings2, WifiOff } from "lucide-react";
import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import { DownloadLibrary } from "@/renderer/components/download-library";
import { Button } from "@/renderer/components/ui/button";
import { Switch } from "@/renderer/components/ui/switch";
import type { DownloadItem } from "@/shared/download-types";

/**
 * Signal arcs that fade out one by one, then a slash draws across. Runs a few
 * cycles and then rests, so the notice doesn't keep the GPU busy while offline.
 */
function OfflineIllustration() {
  return (
    <svg viewBox="0 0 120 96" className="h-24 w-28 text-foreground" aria-hidden>
      <g fill="none" stroke="currentColor" strokeLinecap="round" strokeWidth="7">
        <path className="oa-arc oa-arc-3" d="M10 38a72 72 0 0 1 100 0" />
        <path className="oa-arc oa-arc-2" d="M27 55a48 48 0 0 1 66 0" />
        <path className="oa-arc oa-arc-1" d="M44 72a24 24 0 0 1 32 0" />
      </g>
      <circle cx="60" cy="86" r="6" fill="currentColor" />
      <path
        className="oa-slash"
        d="M22 14 98 90"
        stroke="hsl(var(--destructive))"
        strokeWidth="7"
        strokeLinecap="round"
        fill="none"
      />
    </svg>
  );
}

/** Shown when the network drops (and offline mode is off). */
export function OfflineNotice({
  onEnableOfflineMode,
  onDismiss,
}: {
  onEnableOfflineMode: () => void;
  onDismiss: () => void;
}) {
  return (
    <div
      role="alertdialog"
      aria-labelledby="offline-title"
      aria-describedby="offline-desc"
      className="fixed inset-0 top-12 z-[55] flex items-center justify-center bg-background/90 p-6 animate-in fade-in-0 duration-300 motion-reduce:animate-none"
    >
      <div className="flex max-w-sm flex-col items-center gap-5 text-center">
        <OfflineIllustration />
        <div className="space-y-2">
          <h2 id="offline-title" className="text-2xl font-semibold tracking-tight">
            You&apos;re offline
          </h2>
          <p id="offline-desc" className="text-sm text-muted-foreground">
            MUX can&apos;t reach the internet. Your downloaded episodes still play.
          </p>
        </div>
        <label className="flex w-full cursor-pointer items-center justify-between gap-4 rounded-2xl border border-border bg-card/60 p-4 text-left">
          <span>
            <span className="flex items-center gap-1.5 text-sm font-medium">
              <BatteryCharging className="h-4 w-4 text-emerald-400" />
              Offline mode
            </span>
            <span className="text-xs text-muted-foreground">
              Shows your downloads and saves battery: no network, no animations.
            </span>
          </span>
          <Switch checked={false} onCheckedChange={(on) => on && onEnableOfflineMode()} />
        </label>
        <Button type="button" variant="ghost" onClick={onDismiss} className="rounded-full">
          Keep trying
        </Button>
      </div>
    </div>
  );
}

/**
 * The whole app while offline mode is on: just the downloads library, calm and
 * static. The on-screen toggle appears only while the network is down; when it's
 * back, offline mode is turned off from Settings.
 */
export function OfflineShell({ online, onExit }: { online: boolean; onExit: () => void }) {
  const [items, setItems] = useState<DownloadItem[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    void window.download.getDownloads().then((all) => {
      if (!cancelled) setItems(all.filter((d) => d.status === "completed"));
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const remove = (id: string) => {
    void window.download.clearDownloads([id]);
    setItems((prev) => prev?.filter((d) => d.id !== id) ?? prev);
  };

  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-6 p-6 md:p-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="flex w-fit items-center gap-1.5 rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-xs font-medium text-emerald-300">
            <BatteryCharging className="h-3.5 w-3.5" />
            Offline mode, battery saver on
          </p>
          <h1 className="text-3xl font-semibold tracking-tight">Your downloads</h1>
        </div>
        {online ? (
          <div className="flex items-center gap-3 rounded-2xl border border-border p-3 text-sm">
            <span className="text-muted-foreground">You&apos;re back online.</span>
            <Button asChild size="sm" variant="outline" className="gap-1.5 rounded-full">
              <Link to="/settings#offline-mode">
                <Settings2 className="h-3.5 w-3.5" />
                Settings
              </Link>
            </Button>
          </div>
        ) : (
          <label className="flex cursor-pointer items-center gap-3 rounded-2xl border border-border p-3 text-sm">
            <WifiOff className="h-4 w-4 text-muted-foreground" />
            Offline mode
            <Switch checked onCheckedChange={(on) => !on && onExit()} aria-label="Offline mode" />
          </label>
        )}
      </div>

      {items == null ? null : items.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-border p-16 text-center">
          <Download className="h-7 w-7 text-muted-foreground" />
          <p className="font-medium">No downloaded episodes</p>
          <p className="max-w-sm text-sm text-muted-foreground">
            When you&apos;re online, use the download button on any episode to watch it here later.
          </p>
        </div>
      ) : (
        <DownloadLibrary items={items} onRemove={remove} />
      )}
    </div>
  );
}
