import { ArrowDownToLine, RefreshCw, RotateCw, X } from "lucide-react";
import React, { useState } from "react";

import { BrandMark } from "@/renderer/components/brand-mark";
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
 * Up to three bullet points from the release notes ("- item" lines), else null.
 * Stops at the "Download" section, which only lists the installer files.
 */
function noteBullets(notes: string): string[] | null {
  const lines = notes.split("\n").map((line) => line.trim());
  const downloadAt = lines.findIndex((line) => /^download\b/i.test(line));
  const bullets = (downloadAt >= 0 ? lines.slice(0, downloadAt) : lines)
    .filter((line) => line.startsWith("- "))
    .map((line) => line.slice(2).trim())
    .filter(Boolean);
  return bullets.length > 0 ? bullets.slice(0, 3) : null;
}

/**
 * Bottom-right card when an update is available, downloading, or ready.
 * "Later" hides it for that version until the next one ships.
 *
 * Kept cheap to render: solid background (no backdrop blur), and the only motion is
 * transform/opacity (entry slide, the progress bar's scaleX), which the GPU composites.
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

  const eyebrow =
    state.status === "available"
      ? "Update available"
      : state.status === "downloading"
        ? (state.phase ?? "Downloading")
        : state.status === "ready"
          ? "Ready to install"
          : "Update failed";
  const percent = state.status === "downloading" ? state.percent : null;
  const bullets = state.status === "available" && state.notes ? noteBullets(state.notes) : null;

  return (
    <div
      role="status"
      className="fixed bottom-5 right-5 z-[60] w-[23rem] overflow-hidden rounded-2xl border border-border bg-background shadow-2xl shadow-black/50 animate-in fade-in-0 slide-in-from-bottom-4 duration-300 motion-reduce:animate-none"
    >
      {/* Top edge: a Volt accent line that becomes the download progress bar. */}
      <div className="relative h-[3px] w-full overflow-hidden bg-[hsl(var(--volt))]/15">
        {state.status === "downloading" ? (
          percent == null ? (
            <div className="oa-indeterminate h-full w-1/3 bg-[hsl(var(--volt))]" />
          ) : (
            <div
              className="h-full w-full origin-left bg-[hsl(var(--volt))] transition-transform duration-300 ease-out"
              style={{ transform: `scaleX(${percent / 100})` }}
            />
          )
        ) : (
          <div
            className={cn(
              "h-full w-full",
              state.status === "error" ? "bg-destructive" : "bg-[hsl(var(--volt))]"
            )}
          />
        )}
      </div>

      <div className="p-4">
        <div className="flex items-start gap-3">
          <BrandMark tile className="h-11 w-11 rounded-xl" />
          <div className="min-w-0 flex-1">
            <p
              className={cn(
                "text-[10px] font-semibold uppercase tracking-[0.14em]",
                state.status === "error" ? "text-destructive" : "text-primary"
              )}
            >
              {eyebrow}
            </p>
            <div className="mt-0.5 flex items-baseline gap-2">
              <p className="font-display text-lg font-bold leading-tight tracking-tight">
                {version ? `MUX ${version}` : "MUX"}
              </p>
              {state.status === "downloading" && percent != null ? (
                <span className="font-mono text-sm tabular-nums text-muted-foreground">
                  {percent}%
                </span>
              ) : null}
            </div>
            {version && state.status !== "downloading" ? (
              <p className="mt-1 inline-flex items-center gap-1.5 rounded-full bg-muted px-2 py-0.5 font-mono text-[11px] tabular-nums text-muted-foreground">
                {state.currentVersion}
                <span aria-hidden>→</span>
                <span className="text-foreground">{version}</span>
              </p>
            ) : null}
          </div>
          {state.status !== "downloading" ? (
            <button
              type="button"
              onClick={dismiss}
              aria-label="Hide update notice"
              className="-mr-1 -mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          ) : null}
        </div>

        {/* Body: what's new, progress text, or the reason it can't install. */}
        <div className="mt-3 text-xs leading-relaxed text-muted-foreground">
          {state.status === "available" ? (
            bullets ? (
              <ul className="space-y-1.5">
                {bullets.map((item) => (
                  <li key={item} className="flex gap-2">
                    <span
                      aria-hidden
                      className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-[hsl(var(--volt))]"
                    />
                    <span className="line-clamp-2">{item}</span>
                  </li>
                ))}
              </ul>
            ) : state.notes ? (
              <p className="line-clamp-3 whitespace-pre-line">{state.notes}</p>
            ) : null
          ) : state.status === "downloading" ? (
            <p>You can keep watching while it downloads.</p>
          ) : state.status === "ready" ? (
            <p>Restart MUX to finish updating. It takes a few seconds.</p>
          ) : state.status === "error" ? (
            <p>{state.message}</p>
          ) : null}
          {state.status === "available" && !state.canInstall && state.reason ? (
            <p className="mt-2 text-foreground/80">{state.reason}</p>
          ) : null}
        </div>

        {state.status !== "downloading" ? (
          <div className="mt-4 flex items-center justify-between gap-2">
            <span className="text-[11px] tabular-nums text-muted-foreground">
              {state.status === "available" && state.canInstall && state.sizeMb
                ? `${state.sizeMb} MB`
                : ""}
            </span>
            <div className="flex items-center gap-2">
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
          </div>
        ) : null}
      </div>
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
                : "Checks GitHub when MUX opens, and every hour while it's open.";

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
