import { ImageOff } from "lucide-react";
import React, { useEffect, useState } from "react";

import { cn } from "@/renderer/lib/utils";

interface FallbackImageProps extends Omit<React.ImgHTMLAttributes<HTMLImageElement>, "src"> {
  /** Candidate URLs in order of preference; empty values are skipped. */
  sources: Array<string | null | undefined>;
  /** Classes for the placeholder shown when every source fails. */
  placeholderClassName?: string;
}

/**
 * An image that tries each source in turn when one fails to load (expired CDN
 * links, blocked hosts), then shows a neutral placeholder instead of a broken icon.
 */
export function FallbackImage({
  sources,
  className,
  placeholderClassName,
  alt = "",
  ...props
}: FallbackImageProps) {
  const candidates = sources.filter((s): s is string => typeof s === "string" && s.length > 0);
  const key = candidates.join("|");
  const [index, setIndex] = useState(0);

  // New sources (e.g. a different episode): start again from the first one.
  useEffect(() => {
    setIndex(0);
  }, [key]);

  const src = candidates[index];
  if (!src) {
    return (
      <div
        aria-hidden
        className={cn(
          "flex h-full w-full items-center justify-center bg-muted text-muted-foreground/40",
          placeholderClassName
        )}
      >
        <ImageOff className="h-5 w-5" />
      </div>
    );
  }

  return (
    <img
      {...props}
      key={src}
      src={src}
      alt={alt}
      draggable={false}
      className={className}
      onError={() => setIndex((i) => i + 1)}
    />
  );
}
