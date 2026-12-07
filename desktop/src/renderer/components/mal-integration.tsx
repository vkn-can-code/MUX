import React, { useEffect, useState } from "react";

import { Button } from "@/renderer/components/ui/button";
import type { MalStatus } from "@/shared/mal-types";

/** Settings › Integrations › MyAnimeList. Hidden in builds without a MAL client ID. */
export function MalIntegration() {
  const [status, setStatus] = useState<MalStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void window.mal.getStatus().then(setStatus);
  }, []);

  if (!status?.available) return null;

  const run = async (action: () => Promise<MalStatus>) => {
    setBusy(true);
    setError(null);
    try {
      setStatus(await action());
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "")
          : String(err)
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-4 border-t border-border pt-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="space-y-1 min-w-0 max-w-xl">
        <h3 className="text-sm font-medium">MyAnimeList</h3>
        {error ? (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        ) : null}
        <p className="text-sm text-muted-foreground">
          {busy && !status.connected
            ? "Finish signing in in your browser…"
            : status.connected
              ? `Signed in${status.username ? ` as ${status.username}` : ""}. Episodes you watch update your MyAnimeList too.`
              : "Not connected. Keeps your MyAnimeList progress in step, alongside AniList."}
        </p>
      </div>
      <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
        {status.connected ? (
          <Button
            type="button"
            variant="outline"
            className="w-full sm:w-auto"
            disabled={busy}
            onClick={() => void run(() => window.mal.disconnect())}
          >
            Disconnect
          </Button>
        ) : (
          <Button
            type="button"
            className="w-full sm:w-auto"
            disabled={busy}
            onClick={() => void run(() => window.mal.connect())}
          >
            Connect
          </Button>
        )}
      </div>
    </div>
  );
}
