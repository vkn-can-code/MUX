import { useCallback, useEffect, useState } from "react";

import type { AppNotification, FollowedShow } from "@/shared/notification-types";

/**
 * Notifications and followed shows, kept in sync by push events from the main
 * process (no polling): data is re-read only when something actually changed.
 */
export function useNotifications() {
  const [items, setItems] = useState<AppNotification[]>([]);
  const [follows, setFollows] = useState<FollowedShow[]>([]);

  const refresh = useCallback(async () => {
    try {
      const [list, followed] = await Promise.all([
        window.notifications.list(),
        window.notifications.follows(),
      ]);
      setItems(list);
      setFollows(followed);
    } catch {
      // keep the last good state
    }
  }, []);

  useEffect(() => {
    void refresh();
    return window.notifications.onChange(() => void refresh());
  }, [refresh]);

  return {
    items,
    follows,
    unreadCount: items.filter((n) => !n.read).length,
    isFollowing: (anilistId: number | null | undefined) =>
      anilistId != null && follows.some((f) => f.anilistId === anilistId),
  };
}

/** Show-page path for a notification, opening the episode popup when possible. */
export function notificationPath(n: AppNotification): string {
  if (!n.providerId) {
    return `/search?q=${encodeURIComponent(n.title)}`;
  }
  const params = new URLSearchParams({
    providerId: n.providerId,
    ep: String(n.episode),
    mode: "sub",
  });
  if (n.provider) params.set("provider", n.provider);
  return `/show/${n.anilistId}?${params.toString()}`;
}

export function timeAgo(ms: number): string {
  const min = Math.round((Date.now() - ms) / 60000);
  if (min < 1) return "Just now";
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  return d === 1 ? "Yesterday" : `${d} days ago`;
}
