export type DownloadStatus = "queued" | "downloading" | "completed" | "error" | "cancelled";

export interface DownloadItem {
  id: string;
  showTitle: string;
  episodeIndex: number;
  mode: "sub" | "dub";
  qualityLabel?: string;
  thumbnail?: string | null;
  fileName: string;
  savePath: string;
  status: DownloadStatus;
  progressPercent: number; // 0 to 100
  downloadedBytes?: number;
  totalBytes?: number;
  currentSeconds?: number;
  totalSeconds?: number;
  speed?: string;
  error?: string;
  createdAt: number;
  completedAt?: number;
}

export interface StartDownloadParams {
  showTitle: string;
  episodeIndex: number;
  mode: "sub" | "dub";
  url: string;
  referer: string;
  qualityVariant?: string | null;
  qualityLabel?: string;
  thumbnail?: string | null;
  customSavePath?: string;
  askLocation?: boolean;
  /** Batch downloads save to the default folder without a save dialog per episode. */
  skipSaveDialog?: boolean;
}

export interface DownloadSettings {
  defaultDirectory: string;
  askLocation: boolean;
}

export interface DownloadContext {
  startDownload: (params: StartDownloadParams) => Promise<DownloadItem | null>;
  cancelDownload: (id: string) => Promise<boolean>;
  getDownloads: () => Promise<DownloadItem[]>;
  clearDownloads: (ids?: string[]) => Promise<void>;
  openDownloadFolder: (savePath?: string) => Promise<void>;
  openDownloadFile: (savePath: string) => Promise<boolean>;
  getSettings: () => Promise<DownloadSettings>;
  setSettings: (settings: Partial<DownloadSettings>) => Promise<DownloadSettings>;
  selectDirectory: () => Promise<string | null>;
  onProgress: (callback: (item: DownloadItem) => void) => () => void;
}
