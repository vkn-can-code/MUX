import { contextBridge, ipcRenderer } from "electron";

import type { UpscaleExportJob, UpscaleExportSize } from "@/shared/upscale-types";

import {
  UPSCALE_CANCEL_CHANNEL,
  UPSCALE_LIST_CHANNEL,
  UPSCALE_PROGRESS_EVENT,
  UPSCALE_START_CHANNEL,
} from "./upscale-channels";

export function exposeUpscaleContext() {
  contextBridge.exposeInMainWorld("upscaleExport", {
    start: (downloadId: string, size: UpscaleExportSize) =>
      ipcRenderer.invoke(UPSCALE_START_CHANNEL, downloadId, size) as Promise<UpscaleExportJob>,
    cancel: (jobId: string) => ipcRenderer.invoke(UPSCALE_CANCEL_CHANNEL, jobId) as Promise<void>,
    list: () => ipcRenderer.invoke(UPSCALE_LIST_CHANNEL) as Promise<UpscaleExportJob[]>,
    onProgress: (listener: (job: UpscaleExportJob) => void) => {
      const handler = (_event: unknown, job: UpscaleExportJob) => listener(job);
      ipcRenderer.on(UPSCALE_PROGRESS_EVENT, handler);
      return () => {
        ipcRenderer.removeListener(UPSCALE_PROGRESS_EVENT, handler);
      };
    },
  });
}
