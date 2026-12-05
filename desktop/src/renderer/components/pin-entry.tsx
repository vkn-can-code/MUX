import React, { useEffect, useRef, useState } from "react";

import { cn } from "@/renderer/lib/utils";
import type { ProfileActionResult } from "@/shared/profile-types";

/** Message for a failed PIN action. */
export function pinErrorText(result: ProfileActionResult): string {
  const failure = "reason" in result ? result : null;
  if (failure?.reason === "wait") {
    const seconds = Math.ceil((failure.retryAfterMs ?? 30_000) / 1000);
    return `Too many tries. Try again in ${seconds} seconds.`;
  }
  if (failure?.reason === "denied") return "This can't be changed from this profile.";
  if (failure?.reason === "mismatch") return "The PINs don't match. Try again.";
  return "Wrong PIN. Try again.";
}

/**
 * Four-digit PIN field: one hidden input shown as four boxes. Submits by itself
 * once four digits are typed; a wrong PIN clears it and shakes.
 */
export function PinEntry({
  onSubmit,
  autoFocus = true,
  label = "PIN",
}: {
  onSubmit: (pin: string) => Promise<ProfileActionResult>;
  autoFocus?: boolean;
  label?: string;
}) {
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shake, setShake] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (autoFocus) inputRef.current?.focus();
  }, [autoFocus]);

  const submit = async (value: string) => {
    setBusy(true);
    const result = await onSubmit(value).catch(
      (): ProfileActionResult => ({ ok: false, reason: "pin" })
    );
    setBusy(false);
    if (result.ok) return;
    setError(pinErrorText(result));
    setPin("");
    setShake((n) => n + 1);
    inputRef.current?.focus();
  };

  return (
    <div className="flex flex-col items-center gap-3">
      <label
        key={shake}
        className={cn("relative flex cursor-text gap-3", shake > 0 && "oa-pin-shake")}
        onClick={() => inputRef.current?.focus()}
      >
        <span className="sr-only">{label}</span>
        <input
          ref={inputRef}
          type="password"
          inputMode="numeric"
          autoComplete="off"
          maxLength={4}
          value={pin}
          disabled={busy}
          onChange={(e) => {
            const next = e.target.value.replace(/\D/g, "").slice(0, 4);
            setPin(next);
            setError(null);
            if (next.length === 4) void submit(next);
          }}
          className="absolute inset-0 opacity-0"
        />
        {[0, 1, 2, 3].map((i) => (
          <span
            key={i}
            aria-hidden
            className={cn(
              "flex h-12 w-10 items-center justify-center rounded-lg border text-lg transition-colors",
              i === pin.length ? "border-foreground" : "border-border",
              error && "border-destructive"
            )}
          >
            {i < pin.length ? <span className="h-2.5 w-2.5 rounded-full bg-foreground" /> : null}
          </span>
        ))}
      </label>
      <p role="alert" className="min-h-5 text-sm text-destructive">
        {error ?? ""}
      </p>
    </div>
  );
}
