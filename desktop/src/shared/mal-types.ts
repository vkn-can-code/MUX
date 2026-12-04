export interface MalStatus {
  /** False when this build has no MyAnimeList client ID. */
  available: boolean;
  connected: boolean;
  username: string | null;
}

export interface MalSyncInput {
  anilistId: number;
  episodeNumber: number;
  totalEpisodes?: number | null;
  /** The episode was watched past the watched threshold. */
  episodeCompleted: boolean;
}

export interface MalContext {
  getStatus: () => Promise<MalStatus>;
  /** Opens MyAnimeList in the browser to sign in; resolves when done. */
  connect: () => Promise<MalStatus>;
  disconnect: () => Promise<MalStatus>;
  syncProgress: (input: MalSyncInput) => Promise<void>;
}
