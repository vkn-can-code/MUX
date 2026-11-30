import { Copy, Minus, Square, X } from "lucide-react";
import React, { useEffect, useState } from "react";

import { NotificationCenter } from "@/renderer/components/notification-center";
import { cn } from "@/renderer/lib/utils";

import {
  TitlebarBrand,
  TitlebarDownloads,
  TitlebarNav,
  TitlebarSearch,
} from "./titlebar-nav-search-helper";

export function WindowsTitlebar({
  children,
  className,
}: {
  children?: React.ReactNode;
  className?: string;
}) {
  const [isMaximized, setIsMaximized] = useState(false);

  useEffect(() => {
    window.windowControls
      .isMaximized()
      .then(setIsMaximized)
      .catch(() => setIsMaximized(false));
  }, []);

  return (
    <div className={cn("fixed z-[45] flex min-h-12 w-screen bg-background draglayer", className)}>
      <div className="relative flex w-full items-center gap-1 pl-2">
        <TitlebarBrand />
        <TitlebarNav />
        {children}
        <TitlebarSearch />
        <div className="ml-auto flex items-center gap-2">
          <TitlebarDownloads />
          <NotificationCenter />
          {/* Native-style caption buttons: full height, flush right. */}
          <div className="flex h-12 items-stretch">
            <button
              type="button"
              className="clickable flex w-11 items-center justify-center text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground"
              onClick={() => void window.windowControls.minimize()}
              aria-label="Minimize window"
            >
              <Minus className="h-4 w-4" />
            </button>
            <button
              type="button"
              className="clickable flex w-11 items-center justify-center text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground"
              onClick={() => void window.windowControls.toggleMaximize().then(setIsMaximized)}
              aria-label={isMaximized ? "Restore window" : "Maximize window"}
            >
              {isMaximized ? <Copy className="h-3.5 w-3.5" /> : <Square className="h-3.5 w-3.5" />}
            </button>
            <button
              type="button"
              className="clickable flex w-11 items-center justify-center text-muted-foreground transition-colors hover:bg-red-600 hover:text-white"
              onClick={() => void window.windowControls.close()}
              aria-label="Close window"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
