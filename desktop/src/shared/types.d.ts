import { AppUpdateCheckResult, UpdaterState } from "./app-update-types";
import type { DownloadContext } from "./download-types";
import type { GithubIssuesListResult } from "./github-issues-types";
import type {
  AppNotification,
  FollowedShow,
  NotificationSettings,
} from "./notification-types";
import type { SkipTimesInput, SkipTimeSegment } from "./skip-times-types";
import type { SearchFilterDefinition, SearchFilterValues } from "./search-filters";

interface ThemeContext {
  toggle: () => Promise<boolean>;
  dark: () => Promise<void>;
  light: () => Promise<void>;
  system: () => Promise<boolean>;
  current: () => Promise<"dark" | "light" | "system">;
}

type StreamMode = "sub" | "dub";

type StreamProvider =
  | "hianime"
  | "allanime"
  | "anidb"
  | "animepahe"
  | "animeparadise"
  | "reanime"
  | "senshi";

interface Show {
  id: string;
  providerId: string;
  name: string;
  episodeCount: number;
  mode: StreamMode;
  hasSub?: boolean;
  hasDub?: boolean;
}

interface Bookmark {
  status: "watching" | "plan_to_watch" | "completed" | "rewatching" | "paused" | "dropped";
  show: Show;
  score?: number;
  startedAt?: Date;
  completedAt?: Date;
  progress: number;
  rewatchedCount: number;
  notes?: string;
}

interface ShowSearchResult {
  id: string;
  providerId: string;
  title: {
    english?: string;
    romanji?: string;
    native?: string;
  };
  thumbnail: string | null;
  availableEpisodes?: {
    sub?: number;
    dub?: number;
    raw?: number;
  };
  score?: number;
  status?: string;
  type?: string;
  episodeDuration?: number;
  season?: {
    quarter?: string;
    year?: number;
  };
}

interface Episode {
  id: string;
  providerId: string;
  title: {
    english?: string;
    romanji?: string;
    native?: string;
  };
  thumbnail: string | null;
  index: number;
  mode: StreamMode;
}

interface StreamQualityOption {
  id: string;
  label: string;
  height?: number;
  bandwidth?: number;
}

interface StreamUrlResult {
  url: string;
  referer: string;
  subtitles?: Array<{
    url: string;
    language: string;
    format: string;
    default?: boolean;
  }>;
  qualities?: StreamQualityOption[];
  selectedQuality?: string;
  anilistMediaId?: number;
}

interface TranscodeProgressResult {
  state: "idle" | "running" | "done" | "error";
  progressPercent: number | null;
  message: string;
}

interface ShowDetails {
  id: string;
  providerId: string;
  name: string;
  thumbnail: string | null;
  type: string;
  description?: string | null;
  anilistId?: string | null;
}

export interface AniListRelatedMedia {
  relationType: string;
  media: AniListListMedia & { format?: string | null; type?: string | null };
}

export interface AniListAiringScheduleItem {
  id: number;
  /** Unix seconds. */
  airingAt: number;
  episode: number;
  media: AniListListMedia & { format?: string | null };
}

export interface AniListShowDetails {
  id?: number;
  relations?: {
    edges?: Array<{
      relationType?: string | null;
      node?: (AniListListMedia & { format?: string | null; type?: string | null }) | null;
    } | null> | null;
  } | null;
  streamingEpisodes?: Array<{
    thumbnail?: string | null;
    title?: string | null;
  }> | null;
  bannerImage?: string | null;
  coverImage?: {
    extraLarge?: string | null;
    large?: string | null;
    medium?: string | null;
    color?: string | null;
  } | null;
  description?: string | null;
  title?: {
    english?: string | null;
    romaji?: string | null;
    native?: string | null;
    userPreferred?: string | null;
  } | null;
  duration?: number | null;
  episodes?: number | null;
  averageScore?: number | null;
  season?: string | null;
  seasonYear?: number | null;
  status?: string | null;
  type?: string | null;
  format?: string | null;
  genres?: string[] | null;
  isAdult?: boolean | null;
  popularity?: number | null;
  chapters?: number | null;
  volumes?: number | null;
  startDate?: {
    year?: number | null;
    month?: number | null;
    day?: number | null;
  } | null;
  endDate?: {
    year?: number | null;
    month?: number | null;
    day?: number | null;
  } | null;
  nextAiringEpisode?: {
    airingAt: number;
    timeUntilAiring: number;
    episode: number;
  } | null;
  mediaListEntry?: {
    id: number;
    status: string;
    progress?: number | null;
    startedAt?: AniListFuzzyDate | null;
    completedAt?: AniListFuzzyDate | null;
  } | null;
  isFavourite?: boolean | null;
  studios?: Array<{
    isMain?: boolean | null;
    node: { id: number; name: string };
  }>;
}

export interface AniListMediaPageVariables {
  page?: number;
  /** Results per page (AniList max 50). Defaults to 6, sized for search suggestions. */
  perPage?: number;
  id?: number;
  type?: string;
  isAdult?: boolean;
  search?: string;
  format?: string[];
  status?: string;
  countryOfOrigin?: string;
  source?: string;
  season?: string;
  seasonYear?: number;
  year?: string;
  onList?: boolean;
  yearLesser?: number;
  yearGreater?: number;
  episodeLesser?: number;
  episodeGreater?: number;
  durationLesser?: number;
  durationGreater?: number;
  chapterLesser?: number;
  chapterGreater?: number;
  volumeLesser?: number;
  volumeGreater?: number;
  licensedBy?: number[];
  isLicensed?: boolean;
  genres?: string[];
  excludedGenres?: string[];
  tags?: string[];
  excludedTags?: string[];
  minimumTagRank?: number;
  /** GraphQL expects `[MediaSort]`; a single string is normalized to a one-element array. */
  sort?: string[] | string;
}

export interface AniListMediaPageResult {
  pageInfo: {
    total?: number | null;
    perPage?: number | null;
    currentPage?: number | null;
    lastPage?: number | null;
    hasNextPage?: boolean | null;
  };
  media: AniListShowDetails[];
}

export type AniListIntegrationStatus = { connected: false } | { connected: true; username: string };

export type AniListMediaListStatus =
  | "CURRENT"
  | "PLANNING"
  | "COMPLETED"
  | "REPEATING"
  | "PAUSED"
  | "DROPPED";

export interface AniListFuzzyDate {
  year?: number | null;
  month?: number | null;
  day?: number | null;
}

export interface AniListListMedia {
  id: number;
  title?: {
    english?: string | null;
    romaji?: string | null;
    native?: string | null;
    userPreferred?: string | null;
  } | null;
  coverImage?: {
    extraLarge?: string | null;
    large?: string | null;
    color?: string | null;
  } | null;
  bannerImage?: string | null;
  episodes?: number | null;
  averageScore?: number | null;
  season?: string | null;
  seasonYear?: number | null;
  status?: string | null;
}

export interface AniListListEntry {
  id: number;
  status: AniListMediaListStatus;
  progress: number;
  score?: number;
  repeat: number;
  startedAt?: AniListFuzzyDate | null;
  completedAt?: AniListFuzzyDate | null;
  media: AniListListMedia;
}

export type AniListFavouriteMedia = AniListListMedia & {
  isFavourite: boolean;
};

export interface AniListListPageResult {
  entries: AniListListEntry[];
  pageInfo: {
    total?: number | null;
    perPage?: number | null;
    currentPage?: number | null;
    lastPage?: number | null;
    hasNextPage?: boolean | null;
  };
}

export interface AniListFavouritesPageResult {
  media: AniListFavouriteMedia[];
  pageInfo: {
    total?: number | null;
    perPage?: number | null;
    currentPage?: number | null;
    lastPage?: number | null;
    hasNextPage?: boolean | null;
  };
}

export interface AniListSaveListEntryInput {
  id?: number;
  mediaId?: number;
  status?: AniListMediaListStatus;
  progress?: number;
  startedAt?: AniListFuzzyDate;
  completedAt?: AniListFuzzyDate;
}

export interface AniListSyncWatchProgressInput {
  mediaId: number;
  episodeNumber: number;
  totalEpisodes?: number;
  currentStatus?: AniListMediaListStatus | null;
  listEntryId?: number | null;
  episodeCompleted?: boolean;
}

interface HistoryEntry {
  id: string;
  provider: StreamProvider;
  episode: Episode;
  currentDurationMs: number;
  totalDurationMs: number;
  timestamp: number;
}

interface RecentlyWatchedContext {
  upsert: (entry: HistoryEntry) => Promise<void>;
  upsertSync: (entry: HistoryEntry) => void;
  read: () => Promise<HistoryEntry[]>;
  clear: () => Promise<void>;
  remove: (id: string) => Promise<void>;
  /** Saves watch history to a JSON file the user picks. */
  exportToFile: () => Promise<HistoryTransferResult>;
  /** Merges watch history from a JSON file the user picks. Newer entries win. */
  importFromFile: () => Promise<HistoryTransferResult>;
}

export type HistoryTransferResult =
  | { status: "ok"; count: number; filePath: string }
  | { status: "cancelled" }
  | { status: "error"; message: string };

interface PrivacyContext {
  getIncognito: () => Promise<boolean>;
  setIncognito: (enabled: boolean) => Promise<boolean>;
}

interface AppContext {
  version: () => Promise<string>;
  os: () => Promise<string>;
  /** True when required system dependencies are missing (e.g. Git Bash on Windows). */
  dependenciesRequired: () => Promise<boolean>;
  checkForUpdate: () => Promise<AppUpdateCheckResult>;
  /** Opens the app log directory in the system file manager. */
  openLogsDirectory: () => Promise<void>;
  /** Lists open GitHub issues for the app repository. */
  listGithubIssues: () => Promise<GithubIssuesListResult>;
  /** Lists pinned GitHub issues labeled `breaking`. */
  listPinnedGithubIssues: () => Promise<GithubIssuesListResult>;
  /** Desktop notifications for new episodes of AniList "Watching" shows. */
  getNewEpisodeAlerts: () => Promise<boolean>;
  setNewEpisodeAlerts: (enabled: boolean) => Promise<boolean>;
  /** Offline mode / battery saver (stops background network jobs). */
  offlineMode: {
    get: () => Promise<boolean>;
    set: (enabled: boolean) => Promise<boolean>;
    onChange: (callback: (enabled: boolean) => void) => () => void;
  };
  /** In-app updates from GitHub Releases. */
  updater: {
    getState: () => Promise<UpdaterState>;
    check: () => Promise<UpdaterState>;
    download: () => Promise<UpdaterState>;
    install: () => Promise<void>;
    onState: (callback: (state: UpdaterState) => void) => () => void;
  };
  /** Live per-process memory and CPU, from Electron's app metrics. */
  getProcessMetrics: () => Promise<AppProcessMetric[]>;
}

export interface AppProcessMetric {
  pid: number;
  type: string;
  label: string;
  memoryMb: number;
  cpuPercent: number;
}

interface WindowControlsContext {
  minimize: () => Promise<void>;
  close: () => Promise<void>;
  toggleMaximize: () => Promise<boolean>;
  isMaximized: () => Promise<boolean>;
  /** Shrinks the window to the always-on-top mini player, or restores it. */
  setMiniPlayer: (on: boolean) => Promise<boolean>;
  isMiniPlayer: () => Promise<boolean>;
  onMiniPlayerChange: (callback: (on: boolean) => void) => () => void;
}

export interface UrlOpenerContext {
  openUrl: (url: string) => Promise<void>;
}

export interface ResolveShowOnProviderInput {
  anilistMediaId?: number | null;
  /** Titles to search for, best first (English, romaji, native). */
  titles: string[];
}

export interface ResolvedProviderShow {
  id: string;
  providerId: string;
  title: string;
}

interface StreamProviderContext {
  /** Finds the same show on another provider, or null when it can't be matched. */
  resolveShow: (
    provider: StreamProvider,
    input: ResolveShowOnProviderInput
  ) => Promise<ResolvedProviderShow | null>;
  getActiveProvider: () => Promise<StreamProvider>;
  setActiveProvider: (provider: StreamProvider) => Promise<StreamProvider>;
  search: (query: string, filters?: SearchFilterValues) => Promise<ShowSearchResult[]>;
  getSearchFilters: () => Promise<SearchFilterDefinition[]>;
  getEpisodes: (
    providerId: string,
    mode?: "sub" | "dub",
    providerName?: StreamProvider
  ) => Promise<string[]>;
  getStreamUrl: (
    id: string | null,
    providerId: string | null,
    episode: string,
    mode?: "sub" | "dub",
    providerName?: StreamProvider
  ) => Promise<StreamUrlResult>;
  getStreamProxyBaseUrl: () => Promise<string>;
  prepareTranscodedStream: (
    targetUrl: string,
    referer: string | null,
    variant?: string | null
  ) => Promise<boolean>;
  cancelTranscodedStream: (targetUrl: string, variant?: string | null) => Promise<boolean>;
  getTranscodeProgress: (
    targetUrl: string,
    variant?: string | null
  ) => Promise<TranscodeProgressResult>;
  getShowDetails: (providerId: string, providerName?: StreamProvider) => Promise<ShowDetails>;
  getRecentUploads: (page: number, limit?: number) => Promise<Episode[]>;
}

export interface AniListContext {
  getShowDetails: (mediaId: number) => Promise<AniListShowDetails>;
  search: (variables: AniListMediaPageVariables) => Promise<AniListMediaPageResult>;
  getPopularSeason: () => Promise<AniListShowDetails[]>;
  /** This season by AniList trending (changes daily); used by the Home hero. */
  getTrendingSeason: () => Promise<AniListShowDetails[]>;
  /** Shows AniList users recommend for this one (cached a day in the main process). */
  getRecommendations: (mediaId: number) => Promise<AniListShowDetails[]>;
  /** Episodes airing between two Unix-second timestamps, earliest first. */
  getAiringSchedule: (fromSec: number, toSec: number) => Promise<AniListAiringScheduleItem[]>;

  connect: () => Promise<{ ok: true } | { ok: false; error: string }>;
  disconnect: () => Promise<void>;
  getStatus: () => Promise<AniListIntegrationStatus>;
  /** Runs when the account connects, disconnects or AniList rejects the token. Returns unsubscribe. */
  onStatusChange: (listener: () => void) => () => void;
  openPinAuthPage: () => Promise<void>;
  submitManualToken: (token: string) => Promise<{ ok: true } | { ok: false; error: string }>;

  getMediaList: (
    status: AniListMediaListStatus,
    page?: number
  ) => Promise<AniListListPageResult>;
  getFavourites: (page?: number) => Promise<AniListFavouritesPageResult>;
  saveListEntry: (input: AniListSaveListEntryInput) => Promise<AniListListEntry>;
  deleteListEntry: (listEntryId: number) => Promise<void>;
  toggleFavourite: (mediaId: number) => Promise<boolean>;
  syncWatchProgress: (input: AniListSyncWatchProgressInput) => Promise<AniListListEntry | null>;
}

export interface SkipTimesContext {
  /** Intro/outro/recap timestamps from AniSkip. Empty when none are known. */
  get: (input: SkipTimesInput) => Promise<SkipTimeSegment[]>;
}

export interface NotificationsContext {
  list: () => Promise<AppNotification[]>;
  markRead: (ids?: string[]) => Promise<AppNotification[]>;
  clear: () => Promise<AppNotification[]>;
  follows: () => Promise<FollowedShow[]>;
  follow: (show: Omit<FollowedShow, "followedAt">) => Promise<FollowedShow[]>;
  unfollow: (anilistId: number) => Promise<FollowedShow[]>;
  getSettings: () => Promise<NotificationSettings>;
  setSettings: (patch: Partial<NotificationSettings>) => Promise<NotificationSettings>;
  checkNow: () => Promise<void>;
  onChange: (callback: () => void) => () => void;
  onOpenCenter: (callback: () => void) => () => void;
}

declare global {
  interface Window {
    app: AppContext;
    theme: ThemeContext;
    privacy: PrivacyContext;
    streamProvider: StreamProviderContext;
    anilist: AniListContext;
    recentlyWatched: RecentlyWatchedContext;
    windowControls: WindowControlsContext;
    urlOpener: UrlOpenerContext;
    download: DownloadContext;
    skipTimes: SkipTimesContext;
    notifications: NotificationsContext;
    profiles: import("./profile-types").ProfilesContext;
    mal: import("./mal-types").MalContext;
    upscaleExport: import("./upscale-types").UpscaleExportContext;
  }
}
