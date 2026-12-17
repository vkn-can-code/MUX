/** Output sizes for exporting a download through the Line Field upscaler. */
export type UpscaleExportSize = "4k" | "8k" | "16k";

export interface UpscaleExportJob {
  id: string;
  downloadId: string;
  size: UpscaleExportSize;
  status: "running" | "done" | "error" | "cancelled";
  /** Frames written so far, and the expected total (0 when unknown). */
  done: number;
  total: number;
  /** The finished file (or, for 16K, the folder of PNG frames). */
  outputPath?: string;
  error?: string;
}

export interface UpscaleExportContext {
  /** Starts upscaling a completed download; only one runs at a time. */
  start: (downloadId: string, size: UpscaleExportSize) => Promise<UpscaleExportJob>;
  cancel: (jobId: string) => Promise<void>;
  list: () => Promise<UpscaleExportJob[]>;
  /** Called as a job moves along; returns unsubscribe. */
  onProgress: (listener: (job: UpscaleExportJob) => void) => () => void;
}
