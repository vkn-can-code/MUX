import { ArrowDownToLine, CheckCircle2, Loader2, RefreshCw, RotateCw, X } from "lucide-react";
import React, { useState } from "react";

import { Button } from "@/renderer/components/ui/button";
import { useUpdater } from "@/renderer/hooks/use-updater";
import { cn } from "@/renderer/lib/utils";
import type { UpdaterState } from "@/shared/app-update-types";

const DISMISS_KEY = "oa:updateDismissedVersion";

function readDismissed(): string | null {
  try {
    return window.localStorage.getItem(DISMISS_KEY);
  } catch {
    return null;
  }
}

function UpdateProgress({ percent }: { percent: number | null }) {
  return (
    <div
      className="h-1.5 w-full overflow-hidden rounded-full bg-muted"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent ?? undefined}
    >
      {percent == null ? (
        // No progress info (Windows): a sliding segment shows it's working.
        <div className="oa-indeterminate h-full w-1/3 rounded-full bg-primary" />
      ) : (
        <div
          className="h-full rounded-full bg-primary transition-[width] duration-300"
          style={{ width: `${percent}%` }}
        />
      )}
    </div>
  );
}

/** Buttons and status for the current updater state, shared by the card and Settings. */
function UpdateActions({ state, compact = false }: { state: UpdaterState; compact?: boolean }) {
  if (state.status === "available") {
    return state.canInstall ? (
      <Button
        type="button"
        size={compact ? "sm" : "default"}
        onClick={() => void window.app.updater.download()}
        className="gap-2 rounded-full"
      >
        <ArrowDownToLine className="h-4 w-4" />
        Download and install
      </Button>
    ) : (
      <Button
        type="button"
        size={compact ? "sm" : "default"}
        variant="outline"
        onClick={() => void window.urlOpener.openUrl(state.releaseUrl)}
        className="rounded-full"
      >
        Open release page
      </Button>
    );
  }
  if (state.status === "ready") {
    return (
      <Button
        type="button"
        size={compact ? "sm" : "default"}
        onClick={() => void window.app.updater.install()}
        className="gap-2 rounded-full"
      >
        <RotateCw className="h-4 w-4" />
        Restart to update
      </Button>
    );
  }
  if (state.status === "error" && state.releaseUrl) {
    return (
      <Button
        type="button"
        size={compact ? "sm" : "default"}
        variant="outline"
        onClick={() => void window.urlOpener.openUrl(state.releaseUrl ?? "")}
        className="rounded-full"
      >
        Open release page
      </Button>
    );
  }
  return null;
}

/**
 * Bottom-right card when an update is available, downloading, or ready.
 * "Later" hides it for that version until the next one ships.
 */
export function UpdatePrompt() {
  const state = useUpdater();
  const [dismissed, setDismissed] = useState<string | null>(readDismissed);

  if (!state) return null;
  const version =
    state.status === "available" || state.status === "downloading" || state.status === "ready"
      ? state.version
      : null;
  const visible =
    (state.status === "available" && dismissed !== state.version) ||
    state.status === "downloading" ||
    state.status === "ready" ||
    (state.status === "error" && Boolean(state.releaseUrl));
  if (!visible) return null;

  const dismiss = () => {
    if (!version) return;
    setDismissed(version);
    try {
      window.localStorage.setItem(DISMISS_KEY, version);
    } catch {
      // per-session only
    }
  };

  return (
    <div
      role="status"
      className="fixed bottom-5 right-5 z-[60] w-[22rem] rounded-2xl border border-border bg-background/95 p-4 shadow-2xl shadow-black/40 backdrop-blur-xl animate-in fade-in-0 slide-in-from-bottom-4 duration-300 motion-reduce:animate-none"
    >
      <div className="flex items-start gap-3">
        <span
          className={cn(
            "flex h-9 w-9 shrink-0 items-center justify-center rounded-full",
            state.status === "error"
              ? "bg-destructive/15 text-destructive"
              : "bg-primary/15 text-primary"
          )}
        >
          {state.status === "ready" ? (
            <CheckCircle2 className="h-5 w-5" />
          ) : state.status === "downloading" ? (
            <Loader2 className="h-5 w-5 animate-spin" />
          ) : (
            <ArrowDownToLine className="h-5 w-5" />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">
            {state.status === "available"
              ? `MUX ${state.version} is available`
              : state.status === "downloading"
                ? `Downloading ${state.version}${state.percent != null ? `, ${state.percent}%` : "..."}`
                : state.status === "ready"
                  ? `MUX ${state.version} is ready`
                  : "Update failed"}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {state.status === "available"
              ? state.canInstall
                ? `You have ${state.currentVersion}.${state.sizeMb ? ` ${state.sizeMb} MB download.` : ""}`
                : state.reason
              : state.status === "downloading"
                ? (state.phase ?? "You can keep watching while it downloads.")
                : state.status === "ready"
                  ? "Restart MUX to finish updating. It takes a few seconds."
                  : state.status === "error"
                    ? state.message
                    : null}
          </p>
        </div>
        {state.status !== "downloading" ? (
          <button
            type="button"
            onClick={dismiss}
            aria-label="Hide update notice"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        ) : null}
      </div>

      {state.status === "available" && state.notes ? (
        <p className="mt-3 line-clamp-3 whitespace-pre-line text-xs leading-relaxed text-muted-foreground">
          {state.notes}
        </p>
      ) : null}
      {state.status === "downloading" ? (
        <div className="mt-3">
          <UpdateProgress percent={state.percent} />
        </div>
      ) : null}

      {state.status !== "downloading" ? (
        <div className="mt-4 flex items-center justify-end gap-2">
          {state.status === "available" || state.status === "ready" ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={dismiss}
              className="rounded-full"
            >
              Later
            </Button>
          ) : null}
          <UpdateActions state={state} compact />
        </div>
      ) : null}
    </div>
  );
}

/** Settings "App version" section driven by the same updater. */
export function UpdateSettingsSection() {
  const state = useUpdater();
  const [checking, setChecking] = useState(false);

  const statusLine = !state
    ? "..."
    : state.status === "checking"
      ? "Checking GitHub for updates..."
      : state.status === "up-to-date"
        ? "You're on the latest version."
        : state.status === "available"
          ? `Version ${state.version} is available.${state.canInstall ? "" : ` ${state.reason ?? ""}`}`
          : state.status === "downloading"
            ? `Downloading ${state.version}${state.percent != null ? ` (${state.percent}%)` : ""}...`
            : state.status === "ready"
              ? `Version ${state.version} is downloaded. Restart to finish.`
              : state.status === "error"
                ? `Couldn't update: ${state.message}`
                : "Checks GitHub each time MUX opens, and every 6 hours while it's open.";

  return (
    <section className="flex flex-col gap-4 rounded-xl border border-border p-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 space-y-1">
          <h2 className="text-sm font-medium">
            App version{" "}
            <span className="font-mono tabular-nums text-muted-foreground">
              {state?.currentVersion ?? ""}
            </span>
          </h2>
          <p
            className={cn(
              "text-sm",
              state?.status === "error" ? "text-destructive" : "text-muted-foreground"
            )}
          >
            {statusLine}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {state &&
          (state.status === "available" || state.status === "ready" || state.status === "error") ? (
            <UpdateActions state={state} />
          ) : null}
          <Button
            type="button"
            variant="outline"
            disabled={checking || state?.status === "checking" || state?.status === "downloading"}
            onClick={() => {
              setChecking(true);
              void window.app.updater.check().finally(() => setChecking(false));
            }}
            className="gap-2 rounded-full"
          >
            <RefreshCw
              className={cn(
                "h-4 w-4",
                (checking || state?.status === "checking") && "animate-spin"
              )}
            />
            Check now
          </Button>
        </div>
      </div>
      {state?.status === "downloading" ? <UpdateProgress percent={state.percent} /> : null}
    </section>
  );
}
