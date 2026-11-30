import React from "react";

import { NotificationCenter } from "@/renderer/components/notification-center";
import { cn } from "@/renderer/lib/utils";

import {
  TitlebarBrand,
  TitlebarDownloads,
  TitlebarNav,
  TitlebarSearch,
} from "./titlebar-nav-search-helper";

export function MacTitlebar({
  children,
  className,
}: {
  children?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("fixed z-[45] flex min-h-12 w-screen bg-background draglayer", className)}>
      {/* pl-20 leaves room for the traffic lights (hiddenInset at x 16). */}
      <div className="relative flex w-full items-center gap-1 pl-20 pr-3">
        <TitlebarBrand />
        <TitlebarNav />
        {children}
        <TitlebarSearch />
        <div className="ml-auto flex items-center gap-2">
          <TitlebarDownloads />
          <NotificationCenter />
        </div>
      </div>
    </div>
  );
}
