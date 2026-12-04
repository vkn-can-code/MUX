export type DownloadStatus = "queued" | "downloading" | "completed" | "error" | "cancelled";

export interface DownloadItem {
  id: string;
  /** Show id (AniList id when known), to match watched episodes. Older items lack it. */
  showId?: string;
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
  /** When the episode passed the watched threshold (for auto-delete). */
  watchedAt?: number;
  /** AniList id, for progress sync from the offline player. */
  anilistId?: number;
  /** Stream source and episode, so offline playback can update Continue Watching. */
  history?: DownloadHistoryRef;
}

export interface DownloadHistoryRef {
  provider: string;
  episode: {
    id: string;
    providerId: string;
    title: { english?: string; romanji?: string; native?: string };
    thumbnail: string | null;
    index: number;
    mode: "sub" | "dub";
  };
}

/** What an older download is linked to once its show is matched (see linkShow). */
export interface DownloadShowLink {
  anilistId: number;
  history?: DownloadHistoryRef;
}

export interface StartDownloadParams {
  showId?: string;
  anilistId?: number;
  history?: DownloadHistoryRef;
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
  /** Delete a downloaded episode once it has been watched. */
  autoDeleteWatched: boolean;
  /** Days to keep a watched download before deleting it (0 = right away). */
  autoDeleteAfterDays: number;
}

export interface WatchedEpisodeRef {
  showId?: string | null;
  showTitle?: string | null;
  episodeIndex: number;
}

export interface DownloadStorageShow {
  showTitle: string;
  bytes: number;
  episodes: number;
  watchedEpisodes: number;
  /** Ids of this show's downloaded episodes (for delete actions). */
  ids: string[];
  watchedIds: string[];
}

export interface DownloadStorageUsage {
  directory: string;
  /** Bytes used by MUX's finished downloads. */
  usedBytes: number;
  /** Free space on the download folder's disk, or null if unknown. */
  freeBytes: number | null;
  totalDiskBytes: number | null;
  shows: DownloadStorageShow[];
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
  /** Tell the download manager an episode passed the watched threshold. */
  markWatched: (ref: WatchedEpisodeRef) => Promise<void>;
  /** Links older downloads of a show to its AniList entry and stream source. */
  linkShow: (showTitle: string, link: DownloadShowLink) => Promise<number>;
  getStorageUsage: () => Promise<DownloadStorageUsage>;
  /** Delete downloaded files (and their library entries). */
  deleteFiles: (ids: string[]) => Promise<number>;
  onLibraryChanged: (callback: () => void) => () => void;
  onProgress: (callback: (item: DownloadItem) => void) => () => void;
}
