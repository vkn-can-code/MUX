import { KeyRound, ShieldCheck } from "lucide-react";
import React, { useEffect, useState } from "react";

import { Button } from "@/renderer/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/renderer/components/ui/dialog";

/**
 * Explains the macOS Keychain prompt ("wants to access key 'MUX Safe Storage'")
 * that appears on the first launch after an update. The main process decides when
 * (see main/keychain-notice.ts); this only shows the explanation.
 */
export function KeychainNotice() {
  const [open, setOpen] = useState(false);
  const [dontShowAgain, setDontShowAgain] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void window.app.keychainNotice.take().then((show) => {
      if (!cancelled && show) setOpen(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const close = () => {
    if (dontShowAgain) void window.app.keychainNotice.hideForever();
    setOpen(false);
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent className="max-w-md">
        <DialogHeader className="space-y-3 text-left">
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-primary/15 text-primary">
            <ShieldCheck className="h-6 w-6" />
          </span>
          <DialogTitle>macOS may ask for your password. It&apos;s safe.</DialogTitle>
          <DialogDescription className="text-left leading-relaxed">
            You may see{" "}
            <strong>&ldquo;wants to access key MUX Safe Storage in your keychain&rdquo;</strong>. It
            might say <em>Openanime</em>, MUX&apos;s internal name.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 text-sm text-muted-foreground">
          <p className="flex gap-2.5">
            <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-foreground/70" />
            <span>
              That key encrypts your AniList login and saved sessions on this Mac. It never leaves
              your computer.
            </span>
          </p>
          <p>
            macOS asks after updates because MUX isn&apos;t signed by Apple yet, so each new version
            looks like a new app.
          </p>
          <p className="text-foreground">
            Enter your Mac login password and click <strong>Always Allow</strong>. You won&apos;t be
            asked again until the next update.
          </p>
          <p>If you click Deny, MUX still works, but you may need to sign in to AniList again.</p>
        </div>

        <div className="flex items-center justify-between gap-3 pt-2">
          <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
            <input
              type="checkbox"
              checked={dontShowAgain}
              onChange={(e) => setDontShowAgain(e.target.checked)}
              className="h-3.5 w-3.5 accent-[hsl(var(--primary))]"
            />
            Don&apos;t show this again
          </label>
          <Button type="button" onClick={close} className="rounded-full px-5">
            Got it
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
