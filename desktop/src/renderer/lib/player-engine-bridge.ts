/**
 * The page's handle on the player internals that @videojs/react keeps to itself:
 * its media object (where hls.js reports fatal errors) and the hls.js engine
 * (for in-place recovery). Both are replaced with every new stream, so the
 * bridge tells subscribers when the media object changes.
 */

/** The hls.js methods MUX uses to recover without reloading the player. */
export interface HlsEngineLike {
  startLoad(startPosition?: number): void;
  recoverMediaError(): void;
  swapAudioCodec(): void;
}

/** The player's media object: an EventTarget that also exposes hls.js as `engine`. */
export type PlayerMediaLike = EventTarget & { engine?: unknown };

function isHlsEngine(value: unknown): value is HlsEngineLike {
  const engine = value as Partial<HlsEngineLike> | null | undefined;
  return (
    typeof engine?.startLoad === "function" &&
    typeof engine.recoverMediaError === "function" &&
    typeof engine.swapAudioCodec === "function"
  );
}

export class PlayerEngineBridge {
  #media: PlayerMediaLike | null = null;
  readonly #listeners = new Set<(media: PlayerMediaLike | null) => void>();

  get media(): PlayerMediaLike | null {
    return this.#media;
  }

  /** The hls.js engine, or null for plain video files and before a stream loads. */
  engine(): HlsEngineLike | null {
    const engine = this.#media?.engine;
    return isHlsEngine(engine) ? engine : null;
  }

  setMedia(media: PlayerMediaLike | null): void {
    if (media === this.#media) return;
    this.#media = media;
    for (const listener of this.#listeners) listener(media);
  }

  subscribe(listener: (media: PlayerMediaLike | null) => void): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }
}
