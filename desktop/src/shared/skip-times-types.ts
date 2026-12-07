export type SkipTimeKind = "intro" | "outro" | "recap";

export interface SkipTimeSegment {
  kind: SkipTimeKind;
  /** Segment start, in seconds from the start of the episode. */
  startSec: number;
  /** Segment end, in seconds from the start of the episode. */
  endSec: number;
  /**
   * Safe to skip automatically: a plain intro, outro or recap (not one mixed
   * with story scenes) submitted for a release within a few seconds of this
   * stream's length. Otherwise only the Skip button is offered.
   */
  autoSkip: boolean;
}

export interface SkipTimesInput {
  anilistMediaId: number;
  episode: number;
  /** Episode length in seconds, when known. Helps AniSkip pick matching timestamps. */
  episodeLengthSec?: number | null;
}
