import React, { useSyncExternalStore } from "react";

import { PinEntry } from "@/renderer/components/pin-entry";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/renderer/components/ui/dialog";
import type { ProfileActionResult } from "@/shared/profile-types";

interface PinRequest {
  title: string;
  description?: string;
  submit: (pin: string) => Promise<ProfileActionResult>;
  resolve: (ok: boolean) => void;
}

let current: PinRequest | null = null;
const listeners = new Set<() => void>();
const publish = (next: PinRequest | null) => {
  current = next;
  for (const listener of listeners) listener();
};

/**
 * Asks for a PIN in a dialog. `submit` runs the action with the PIN; the dialog
 * stays open on a wrong PIN and resolves true once it succeeds (false if closed).
 */
export function askPin(request: Omit<PinRequest, "resolve">): Promise<boolean> {
  current?.resolve(false);
  return new Promise((resolve) => publish({ ...request, resolve }));
}

/** Mounted once at the app root. */
export function PinPromptHost() {
  const request = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => current
  );

  return (
    <Dialog
      open={request != null}
      onOpenChange={(open) => {
        if (!open && request) {
          request.resolve(false);
          publish(null);
        }
      }}
    >
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>{request?.title}</DialogTitle>
          {request?.description ? (
            <DialogDescription>{request.description}</DialogDescription>
          ) : null}
        </DialogHeader>
        {request ? (
          <PinEntry
            key={request.title}
            onSubmit={async (pin) => {
              const result = await request.submit(pin);
              if (result.ok) {
                request.resolve(true);
                publish(null);
              }
              return result;
            }}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
