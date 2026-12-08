import { contextBridge, ipcRenderer } from "electron";

import type { SkipTimeSegment, SkipTimesInput } from "@/shared/skip-times-types";

import { SKIP_TIMES_GET_CHANNEL } from "./skip-times-channels";

export function exposeSkipTimesContext() {
  contextBridge.exposeInMainWorld("skipTimes", {
    get: (input: SkipTimesInput) =>
      ipcRenderer.invoke(SKIP_TIMES_GET_CHANNEL, input) as Promise<SkipTimeSegment[]>,
  });
}
