import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { type Anime4KInfo, type Anime4KMode, startAnime4K } from "@/renderer/lib/anime4k";
import { subtitleCueStyle, useSubtitlePreferences } from "@/renderer/lib/subtitle-preferences";

/** Active subtitle lines of the showing text track (the canvas covers native cues). */
function useActiveCueLines(video: HTMLVideoElement | null, enabled: boolean): string[] {
  const [lines, setLines] = useState<string[]>([]);
  useEffect(() => {
    if (!video || !enabled) {
      setLines([]);
      return;
    }
    const tracks = video.textTracks;
    let current: TextTrack | null = null;
    const read = () => {
      const cues = current?.activeCues;
      const next: string[] = [];
      for (let i = 0; cues && i < cues.length; i++) {
        const text = (cues[i] as VTTCue).text ?? "";
        // Plain text: drop WebVTT/HTML tags such as <i> and <c.x>.
        next.push(...text.replace(/<[^>]+>/g, "").split("\n"));
      }
      setLines(next.filter((l) => l.trim()));
    };
    const pick = () => {
      current?.removeEventListener("cuechange", read);
      current = null;
      for (let i = 0; i < tracks.length; i++) {
        if (tracks[i].mode === "showing") current = tracks[i];
      }
      current?.addEventListener("cuechange", read);
      read();
    };
    pick();
    tracks.addEventListener("change", pick);
    tracks.addEventListener("addtrack", pick);
    return () => {
      current?.removeEventListener("cuechange", read);
      tracks.removeEventListener("change", pick);
      tracks.removeEventListener("addtrack", pick);
    };
  }, [video, enabled]);
  return lines;
}

/**
 * Anime4K output over the video, inside the player's layer slot (above the
 * video, below the controls), plus the subtitles it would otherwise cover.
 * Restarts when the video, its resolution or (for Strong) the window size changes.
 */
export function Anime4KLayer({
  shellRef,
  videoRef,
  mode,
  sourceKey,
  onUnavailable,
  onInfo,
}: {
  shellRef: React.RefObject<HTMLElement>;
  videoRef: React.RefObject<HTMLVideoElement>;
  mode: Anime4KMode;
  /** Changes whenever the player swaps its video element (new stream). */
  sourceKey: string;
  onUnavailable: () => void;
  /** What it's doing ("720p → 1440p"), or null when off or not running. */
  onInfo?: (info: Anime4KInfo | null) => void;
}) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [video, setVideo] = useState<HTMLVideoElement | null>(null);
  const [running, setRunning] = useState(false);
  const [restart, setRestart] = useState(0);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const unavailableRef = useRef(onUnavailable);
  unavailableRef.current = onUnavailable;
  const infoRef = useRef(onInfo);
  infoRef.current = onInfo;
  const [subtitlePrefs] = useSubtitlePreferences();

  // Find the slot and video once the player has mounted them.
  useEffect(() => {
    let frame = 0;
    const find = () => {
      const found = shellRef.current?.querySelector<HTMLElement>(".oa-a4k-slot") ?? null;
      if (found && videoRef.current) {
        setSlot(found);
        setVideo(videoRef.current);
      } else {
        frame = requestAnimationFrame(find);
      }
    };
    find();
    return () => cancelAnimationFrame(frame);
  }, [shellRef, videoRef, sourceKey]);

  // New resolution (quality switch) or, when upscaling, a new window size: rebuild.
  useEffect(() => {
    if (!video || mode === "off") return;
    let timer = 0;
    const later = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setRestart((n) => n + 1), 300);
    };
    video.addEventListener("resize", later);
    if (mode !== "sharpen") window.addEventListener("resize", later);
    return () => {
      window.clearTimeout(timer);
      video.removeEventListener("resize", later);
      window.removeEventListener("resize", later);
    };
  }, [video, mode]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!video || !canvas || mode === "off") return;
    let stop: (() => void) | null = null;
    let cancelled = false;
    const fail = () => {
      if (cancelled) return;
      setRunning(false);
      unavailableRef.current();
    };
    startAnime4K(video, canvas, mode, fail, (info) => infoRef.current?.(info))
      .then((s) => {
        if (cancelled) s();
        else {
          stop = s;
          setRunning(true);
        }
      })
      .catch(fail);
    return () => {
      cancelled = true;
      setRunning(false);
      infoRef.current?.(null);
      stop?.();
    };
  }, [video, slot, mode, restart]);

  // The upscaler draws subtitles itself: hide the browser's copy under it, or
  // it can show through as a second line.
  useEffect(() => {
    if (!video || !running) return;
    video.classList.add("oa-a4k-on");
    return () => video.classList.remove("oa-a4k-on");
  }, [video, running]);

  const lines = useActiveCueLines(video, running);
  if (!slot || mode === "off") return null;
  const cue = subtitleCueStyle(subtitlePrefs);

  return createPortal(
    <>
      <canvas
        ref={canvasRef}
        className="absolute inset-0 h-full w-full bg-black object-contain"
        // Hidden until the first sharpened frame, so the plain video shows meanwhile.
        style={{ visibility: running ? "visible" : "hidden" }}
      />
      {running && lines.length > 0 ? (
        <div className="absolute inset-x-0 bottom-[8%] flex flex-col items-center gap-0.5 px-[5%] text-center">
          {lines.map((line, i) => (
            <span
              key={i}
              className="whitespace-pre-wrap rounded px-1.5 leading-snug"
              style={{
                color: cue.color,
                fontSize: cue.fontSize,
                background: cue.background,
                textShadow: cue.textShadow,
              }}
            >
              {line}
            </span>
          ))}
        </div>
      ) : null}
    </>,
    slot
  );
}
