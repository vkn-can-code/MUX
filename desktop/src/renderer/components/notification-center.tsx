import { Bell, BellOff, Settings2 } from "lucide-react";
import React, { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";

import { FallbackImage } from "@/renderer/components/fallback-image";
import { Popover, PopoverContent, PopoverTrigger } from "@/renderer/components/ui/popover";
import { notificationPath, timeAgo, useNotifications } from "@/renderer/hooks/use-notifications";
import { cn } from "@/renderer/lib/utils";

/**
 * Titlebar bell with an unread badge and a popover of new-episode notifications.
 * Opening it marks everything read; a desktop-notification click opens it too.
 */
export function NotificationCenter() {
  const navigate = useNavigate();
  const { items, follows, unreadCount } = useNotifications();
  const [open, setOpen] = useState(false);

  useEffect(() => window.notifications.onOpenCenter(() => setOpen(true)), []);

  // Mark read shortly after opening, so the unread highlight is still visible on open.
  useEffect(() => {
    if (!open || unreadCount === 0) return;
    const timer = setTimeout(() => void window.notifications.markRead(), 1200);
    return () => clearTimeout(timer);
  }, [open, unreadCount]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} new` : "Notifications"}
          className="clickable relative flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground data-[state=open]:bg-foreground/10 data-[state=open]:text-foreground"
        >
          <Bell className="h-4 w-4" />
          {unreadCount > 0 ? (
            <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold tabular-nums text-primary-foreground ring-2 ring-background">
              {unreadCount > 9 ? "9+" : unreadCount}
            </span>
          ) : null}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={8} className="clickable w-96 p-0">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <div>
            <p className="text-sm font-semibold">Notifications</p>
            <p className="text-xs text-muted-foreground">
              {follows.length > 0
                ? `Following ${follows.length} show${follows.length === 1 ? "" : "s"}`
                : "Follow a show to hear about new episodes"}
            </p>
          </div>
          <div className="flex items-center gap-1">
            {items.length > 0 ? (
              <button
                type="button"
                onClick={() => void window.notifications.clear()}
                className="rounded-md px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              >
                Clear all
              </button>
            ) : null}
            <Link
              to="/settings#notifications"
              onClick={() => setOpen(false)}
              aria-label="Notification settings"
              className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              <Settings2 className="h-4 w-4" />
            </Link>
          </div>
        </div>

        {items.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-6 py-10 text-center">
            <BellOff className="h-6 w-6 text-muted-foreground/60" />
            <p className="text-sm font-medium">No new episodes yet</p>
            <p className="text-xs text-muted-foreground">
              Press Follow on a show page. When a new episode airs, it appears here.
            </p>
          </div>
        ) : (
          <ul className="max-h-[26rem] overflow-y-auto p-1.5">
            {items.map((n) => (
              <li key={n.id}>
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    void navigate(notificationPath(n));
                  }}
                  className={cn(
                    "flex w-full items-center gap-3 rounded-lg p-2 text-left transition-colors hover:bg-accent",
                    !n.read && "bg-primary/[0.07]"
                  )}
                >
                  <span className="h-14 w-10 shrink-0 overflow-hidden rounded-md bg-muted">
                    <FallbackImage
                      sources={[n.coverUrl]}
                      loading="lazy"
                      className="h-full w-full object-cover"
                    />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="text-sm font-medium">Episode {n.episode} is out</span>
                    <span className="truncate text-xs text-muted-foreground">{n.title}</span>
                    <span className="text-[11px] text-muted-foreground/70">
                      {timeAgo(n.createdAt)}
                      {n.source === "anilist" ? ", from your AniList list" : ""}
                    </span>
                  </span>
                  {!n.read ? (
                    <span aria-label="New" className="h-2 w-2 shrink-0 rounded-full bg-primary" />
                  ) : null}
                </button>
              </li>
            ))}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}
