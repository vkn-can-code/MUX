import React, { useCallback, useState } from "react";
import { useNavigate } from "react-router-dom";

import { DisabledStreamProviderDialog } from "@/renderer/components/disabled-stream-provider-dialog";
import { watchedRatio } from "@/renderer/lib/player-preferences";
import { type StreamProviderName, isHistoryProviderDisabled } from "@/shared/stream-providers";
import type { HistoryEntry } from "@/shared/types";

export function useResumeHistoryEntry() {
  const navigate = useNavigate();
  const [disabledProvider, setDisabledProvider] = useState<StreamProviderName | null>(null);

  /**
   * Opens a history entry. A finished episode isn't resumed at its last
   * seconds: with `nextIfFinished` (Continue watching, whose card says "Up
   * next") the following episode starts; otherwise it plays from the start.
   */
  const resumeHistoryEntry = useCallback(
    (entry: HistoryEntry, options?: { nextIfFinished?: boolean }) => {
      if (isHistoryProviderDisabled(entry.provider)) {
        setDisabledProvider(entry.provider);
        return;
      }

      const finished =
        entry.totalDurationMs > 0 &&
        entry.currentDurationMs / entry.totalDurationMs >= watchedRatio();
      const episode =
        finished && options?.nextIfFinished
          ? { ...entry.episode, index: entry.episode.index + 1 }
          : entry.episode;
      void navigate("/watch", {
        state: {
          episode,
          providerOverride: entry.provider,
          ...(!finished && entry.currentDurationMs > 0
            ? { resumeFromMs: entry.currentDurationMs }
            : {}),
        },
      });
    },
    [navigate]
  );

  const disabledProviderDialog = (
    <DisabledStreamProviderDialog
      provider={disabledProvider}
      open={disabledProvider !== null}
      onOpenChange={(open) => {
        if (!open) {
          setDisabledProvider(null);
        }
      }}
    />
  );

  return { resumeHistoryEntry, disabledProviderDialog };
}
