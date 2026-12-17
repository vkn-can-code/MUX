import { createPlayer, useMedia } from "@videojs/react";
import { HlsVideo } from "@videojs/react/media/hls-video";
import { Video, VideoSkin, videoFeatures } from "@videojs/react/video";
import "@videojs/react/video/skin.css";
import React, { memo, useEffect, useMemo, useRef } from "react";

import type { PlayerEngineBridge, PlayerMediaLike } from "@/renderer/lib/player-engine-bridge";
import { isHlsPlaylistUrl } from "@/shared/utils/hls-url";

import "./videojs-react-player.css";

// eslint-disable-next-line @typescript-eslint/no-unsafe-assignment -- beta package types currently resolve createPlayer as any in this toolchain.
const Player = createPlayer({ features: videoFeatures });

/**
 * Stable references for HlsVideo props. These MUST be module-level — passing
 * a fresh object/string on every render causes @videojs/react's HlsVideo to
 * destroy and re-create the hls.js instance, which re-loads the playlist and
 * re-fetches segments from the start (causing playback to jump back to 0
 * whenever the parent re-renders, e.g. on mouse move showing controls).
 */
const HLS_VIDEO_CONFIG = {
  defaultAudioCodec: "mp4a.40.2",
  // hls.js keeps every played segment by default, so memory grew for the whole
  // episode. Keep 60s behind the playhead (quick rewinds stay instant).
  backBufferLength: 60,
  // Read a minute ahead (two when the connection keeps up) so a slow or bursty
  // source doesn't stall playback. About 40-80 MB for 1080p.
  maxBufferLength: 60,
  maxMaxBufferLength: 120,
  // Start fetching the first segment while the playlist is still being parsed.
  startFragPrefetch: true,
  // Badly cut streams leave small gaps between segments: step over them
  // instead of stopping (hls.js's default only jumps 0.1s).
  maxBufferHole: 0.5,
  nudgeMaxRetry: 6,
  // Anime sources are often slow to answer. Wait longer and retry more before
  // a segment counts as failed; MUX's own recovery takes over after that.
  fragLoadPolicy: {
    default: {
      maxTimeToFirstByteMs: 20_000,
      maxLoadTimeMs: 120_000,
      timeoutRetry: { maxNumRetry: 4, retryDelayMs: 0, maxRetryDelayMs: 0 },
      errorRetry: { maxNumRetry: 6, retryDelayMs: 1_000, maxRetryDelayMs: 8_000 },
    },
  },
  playlistLoadPolicy: {
    default: {
      maxTimeToFirstByteMs: 15_000,
      maxLoadTimeMs: 30_000,
      timeoutRetry: { maxNumRetry: 2, retryDelayMs: 0, maxRetryDelayMs: 0 },
      errorRetry: { maxNumRetry: 3, retryDelayMs: 1_000, maxRetryDelayMs: 8_000 },
    },
  },
  manifestLoadPolicy: {
    default: {
      maxTimeToFirstByteMs: 15_000,
      maxLoadTimeMs: 30_000,
      timeoutRetry: { maxNumRetry: 2, retryDelayMs: 0, maxRetryDelayMs: 0 },
      errorRetry: { maxNumRetry: 2, retryDelayMs: 1_000, maxRetryDelayMs: 8_000 },
    },
  },
} as const;
const HLS_SOURCE_TYPE = "application/vnd.apple.mpegurl";
const HLS_PREFER_PLAYBACK = "mse";
const PLAYER_CLASS_NAME =
  "absolute inset-0 h-full w-full object-contain bg-black !rounded-none !border-0";

export interface PlayerSubtitleTrack {
  src: string;
  label: string;
  srclang: string;
  default?: boolean;
}

interface VideoJsReactPlayerProps {
  src?: string;
  className?: string;
  videoRef: React.RefObject<HTMLVideoElement>;
  subtitleTracks?: PlayerSubtitleTrack[];
  /** Label of the single active subtitle track, or null for off. */
  activeSubtitleLabel?: string | null;
  /** Shift subtitles by this many seconds (positive = later). */
  subtitleOffsetSec?: number;
  /** The player's captions button or C key turned subtitles off (false) or on (true). */
  onSubtitleToggle?: (on: boolean) => void;
  onLoadedMetadata?: React.ReactEventHandler<HTMLVideoElement>;
  onPause?: React.ReactEventHandler<HTMLVideoElement>;
  onEnded?: React.ReactEventHandler<HTMLVideoElement>;
  onPlaying?: React.ReactEventHandler<HTMLVideoElement>;
  onError?: React.ReactEventHandler<HTMLVideoElement>;
  /** Hands the page the player's media object and hls.js engine, for recovery. */
  engineBridge?: PlayerEngineBridge;
}

/** Inside the player: passes its media object to the bridge. Renders nothing. */
function EngineBridgeConnector({ bridge }: { bridge: PlayerEngineBridge }): null {
  const media = useMedia() as unknown as PlayerMediaLike | null;
  useEffect(() => {
    bridge.setMedia(media);
    return () => {
      if (bridge.media === media) bridge.setMedia(null);
    };
  }, [bridge, media]);
  return null;
}

function isHlsSourceUrl(src?: string): boolean {
  if (!src) return false;
  try {
    const parsed = new URL(src);
    // Local transcode playlists are always HLS.
    if (parsed.pathname.startsWith("/transcode/") && parsed.pathname.endsWith(".m3u8")) {
      return true;
    }
    // Prefer the upstream target inside ?url= — proxy paths like /stream/playlist.m3u8
    // must not force HLS mode when the real source is an mp4.
    const nested = parsed.searchParams.get("url");
    if (nested) return isHlsPlaylistUrl(nested);
  } catch {
    // fall through
  }
  return isHlsPlaylistUrl(src);
}

/** Exactly one subtitle track may be `showing`; everything else stays disabled. */
function applyActiveSubtitle(
  video: HTMLVideoElement,
  activeLabel: string | null | undefined
): void {
  const wanted = activeLabel?.trim() ? activeLabel.trim().toLowerCase() : null;
  const textTracks = video.textTracks;
  // Only the first track with that label: two tracks sharing a label (for
  // example one from the stream and one we attached) would show every line twice.
  let shown = false;
  for (let i = 0; i < textTracks.length; i++) {
    const textTrack = textTracks[i];
    if (!textTrack || (textTrack.kind !== "subtitles" && textTrack.kind !== "captions")) continue;
    const isActive = !shown && wanted != null && textTrack.label.toLowerCase() === wanted;
    if (isActive) shown = true;
    const nextMode: TextTrackMode = isActive ? "showing" : "disabled";
    if (textTrack.mode !== nextMode) {
      textTrack.mode = nextMode;
    }
  }
}

/** Offset already applied to each track's cues, so changes apply as a delta. */
const appliedCueOffsets = new WeakMap<TextTrack, number>();

/** Moves every loaded subtitle cue so the track matches `offsetSec`. */
function applySubtitleOffset(video: HTMLVideoElement, offsetSec: number): void {
  const textTracks = video.textTracks;
  for (let i = 0; i < textTracks.length; i++) {
    const track = textTracks[i];
    if (!track || track.kind !== "subtitles" || !track.cues || track.cues.length === 0) continue;
    const delta = offsetSec - (appliedCueOffsets.get(track) ?? 0);
    if (delta === 0) continue;
    for (let j = 0; j < track.cues.length; j++) {
      const cue = track.cues[j];
      if (!cue) continue;
      cue.startTime = Math.max(0, cue.startTime + delta);
      cue.endTime = Math.max(cue.startTime, cue.endTime + delta);
    }
    appliedCueOffsets.set(track, offsetSec);
  }
}

function attachSubtitleTracks(
  video: HTMLVideoElement,
  subtitleTracks: PlayerSubtitleTrack[] | undefined,
  activeLabel: string | null | undefined
): void {
  video.querySelectorAll("track[data-oa-sub]").forEach((el) => el.remove());

  for (const track of subtitleTracks ?? []) {
    const el = document.createElement("track");
    el.kind = "subtitles";
    el.label = track.label;
    el.srclang = track.srclang;
    el.src = track.src;
    // Never set the HTML `default` attribute — browsers may enable every defaulted
    // track at once. Selection is driven exclusively by `activeSubtitleLabel`.
    el.dataset.oaSub = "1";
    video.appendChild(el);
  }

  applyActiveSubtitle(video, activeLabel);
}

function subtitleTracksKey(tracks: PlayerSubtitleTrack[] | undefined): string {
  if (!tracks?.length) return "";
  return tracks
    .map((t) => `${t.srclang}\0${t.label}\0${t.src}\0${t.default ? "1" : "0"}`)
    .join("\n");
}

type StableMediaHandlers = {
  onLoadedMetadata: React.ReactEventHandler<HTMLVideoElement>;
  onPause: React.ReactEventHandler<HTMLVideoElement>;
  onEnded: React.ReactEventHandler<HTMLVideoElement>;
  onPlaying: React.ReactEventHandler<HTMLVideoElement>;
  onError: React.ReactEventHandler<HTMLVideoElement>;
};

/**
 * @videojs/react@10-beta's HlsVideo computes `attachMediaElement(mediaApi)` as
 * an inline arrow ref on every render, and `useComposedRefs` includes it in its
 * `useCallback` deps. The composed ref therefore changes identity on every
 * render, which makes React invoke its cleanup (`media.detach()` →
 * `hls.detachMedia()`) and then the new ref (`hls.attachMedia()`) — producing
 * a brief black flash and segment re-fetches whenever this tree re-renders.
 *
 * Only remount/re-render this when the media source itself changes.
 */
interface MediaSurfaceProps {
  src?: string;
  className?: string;
  videoRef: React.RefObject<HTMLVideoElement>;
  handlers: StableMediaHandlers;
  engineBridge?: PlayerEngineBridge;
}

function MediaSurfaceInner({
  src,
  className,
  videoRef,
  handlers,
  engineBridge,
}: MediaSurfaceProps) {
  const isHlsSource = isHlsSourceUrl(src);
  const mediaClassName = useMemo(() => {
    if (!className) return PLAYER_CLASS_NAME;
    return `${className} !rounded-none !border-0`;
  }, [className]);

  return (
    <Player.Provider>
      {engineBridge ? <EngineBridgeConnector bridge={engineBridge} /> : null}
      <VideoSkin className="oa-videojs-player h-full w-full !bg-black !rounded-none !border-0">
        {isHlsSource ? (
          <HlsVideo
            ref={videoRef}
            src={src}
            type={HLS_SOURCE_TYPE}
            preferPlayback={HLS_PREFER_PLAYBACK}
            config={HLS_VIDEO_CONFIG}
            className={mediaClassName}
            autoPlay
            playsInline
            crossOrigin="anonymous"
            onLoadedMetadata={handlers.onLoadedMetadata}
            onPause={handlers.onPause}
            onEnded={handlers.onEnded}
            onPlaying={handlers.onPlaying}
            onError={handlers.onError}
          />
        ) : (
          <Video
            ref={videoRef}
            src={src}
            className={mediaClassName}
            autoPlay
            playsInline
            crossOrigin="anonymous"
            onLoadedMetadata={handlers.onLoadedMetadata}
            onPause={handlers.onPause}
            onEnded={handlers.onEnded}
            onPlaying={handlers.onPlaying}
            onError={handlers.onError}
          />
        )}
        {/* Layer above the video and below the controls (upscaler output). Prop-less
            so it never re-renders this memoized surface. */}
        <div className="oa-upscale-slot" aria-hidden />
      </VideoSkin>
    </Player.Provider>
  );
}

const MediaSurface = memo(MediaSurfaceInner, (prev, next) => {
  return (
    prev.src === next.src &&
    prev.className === next.className &&
    prev.videoRef === next.videoRef &&
    prev.handlers === next.handlers &&
    prev.engineBridge === next.engineBridge
  );
});

/**
 * Outer shell always runs so subtitle selection / parent handlers stay fresh via
 * refs, while MediaSurface (and thus HlsVideo) only re-renders when src changes.
 */
export function VideoJsReactPlayer({
  src,
  className,
  videoRef,
  subtitleTracks,
  activeSubtitleLabel = null,
  subtitleOffsetSec = 0,
  onSubtitleToggle,
  onLoadedMetadata,
  onPause,
  onEnded,
  onPlaying,
  onError,
  engineBridge,
}: VideoJsReactPlayerProps) {
  const subtitleTracksRef = useRef(subtitleTracks);
  const activeSubtitleLabelRef = useRef(activeSubtitleLabel);
  const onLoadedMetadataRef = useRef(onLoadedMetadata);
  const onPauseRef = useRef(onPause);
  const onEndedRef = useRef(onEnded);
  const onPlayingRef = useRef(onPlaying);
  const onErrorRef = useRef(onError);

  const onSubtitleToggleRef = useRef(onSubtitleToggle);
  onSubtitleToggleRef.current = onSubtitleToggle;
  subtitleTracksRef.current = subtitleTracks;
  activeSubtitleLabelRef.current = activeSubtitleLabel;
  onLoadedMetadataRef.current = onLoadedMetadata;
  onPauseRef.current = onPause;
  onEndedRef.current = onEnded;
  onPlayingRef.current = onPlaying;
  onErrorRef.current = onError;

  const handlers = useMemo<StableMediaHandlers>(
    () => ({
      onLoadedMetadata: (event) => {
        attachSubtitleTracks(
          event.currentTarget,
          subtitleTracksRef.current,
          activeSubtitleLabelRef.current
        );
        onLoadedMetadataRef.current?.(event);
      },
      onPause: (event) => {
        onPauseRef.current?.(event);
      },
      onEnded: (event) => {
        onEndedRef.current?.(event);
      },
      onPlaying: (event) => {
        onPlayingRef.current?.(event);
      },
      onError: (event) => {
        onErrorRef.current?.(event);
      },
    }),
    []
  );

  const tracksKey = subtitleTracksKey(subtitleTracks);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !src) return;
    attachSubtitleTracks(video, subtitleTracksRef.current, activeSubtitleLabelRef.current);
  }, [src, tracksKey, videoRef]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    applyActiveSubtitle(video, activeSubtitleLabel);
  }, [activeSubtitleLabel, videoRef, src]);

  // The skin's captions button (and the C key) switch every subtitle track at
  // once. Read that as the user's on/off choice, keep a single track showing,
  // and tell the parent so its selection follows.
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const onChange = () => {
      const wanted = activeSubtitleLabelRef.current;
      let showing = 0;
      for (let i = 0; i < video.textTracks.length; i++) {
        const t = video.textTracks[i];
        if ((t.kind === "subtitles" || t.kind === "captions") && t.mode === "showing") showing++;
      }
      const expected = wanted ? 1 : 0;
      if (showing === expected) return;
      if (showing === 0 && wanted) {
        // Turned off: tell the parent; it clears the selection.
        if (onSubtitleToggleRef.current) onSubtitleToggleRef.current(false);
        else applyActiveSubtitle(video, wanted);
        return;
      }
      if (!wanted) {
        // Turned on while off: hide them again until the parent picks a track.
        applyActiveSubtitle(video, null);
        onSubtitleToggleRef.current?.(true);
        return;
      }
      applyActiveSubtitle(video, wanted);
    };

    video.textTracks.addEventListener("change", onChange);
    return () => {
      video.textTracks.removeEventListener("change", onChange);
    };
  }, [videoRef, src, tracksKey]);

  // Subtitle timing offset: applied now, and again whenever a track's cues load
  // (cues only exist once a track is enabled and its file has been fetched).
  const subtitleOffsetRef = useRef(subtitleOffsetSec);
  subtitleOffsetRef.current = subtitleOffsetSec;
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    applySubtitleOffset(video, subtitleOffsetSec);
  }, [subtitleOffsetSec, videoRef, src, tracksKey, activeSubtitleLabel]);
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const reapply = () => applySubtitleOffset(video, subtitleOffsetRef.current);
    // <track> load events don't bubble, so listen in the capture phase.
    video.addEventListener("load", reapply, true);
    video.textTracks.addEventListener("change", reapply);
    return () => {
      video.removeEventListener("load", reapply, true);
      video.textTracks.removeEventListener("change", reapply);
    };
  }, [videoRef, src, tracksKey]);

  return (
    <MediaSurface
      src={src}
      className={className}
      videoRef={videoRef}
      handlers={handlers}
      engineBridge={engineBridge}
    />
  );
}
