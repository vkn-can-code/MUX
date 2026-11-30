/** A series the user follows for new-episode notifications (stored locally). */
export interface FollowedShow {
  /** AniList media id: airing data comes from AniList. */
  anilistId: number;
  title: string;
  coverUrl: string | null;
  /** Provider ids, so a notification can open the show page directly. */
  providerId: string;
  provider?: string;
  followedAt: number;
}

export interface AppNotification {
  id: string;
  anilistId: number;
  title: string;
  coverUrl: string | null;
  episode: number;
  /** Where to open: show page params. Missing for AniList-list shows never opened here. */
  providerId?: string;
  provider?: string;
  /** "follow" = from the Follow button; "anilist" = from the AniList Watching list. */
  source: "follow" | "anilist";
  createdAt: number;
  read: boolean;
}

export interface NotificationSettings {
  /** Show OS desktop notifications (the in-app center always records). */
  desktop: boolean;
  /** Also watch the user's AniList "Watching" list (needs AniList connected). */
  anilistWatching: boolean;
}
