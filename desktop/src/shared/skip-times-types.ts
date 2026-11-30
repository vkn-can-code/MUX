export type SkipTimeKind = "intro" | "outro" | "recap";

export interface SkipTimeSegment {
  kind: SkipTimeKind;
  /** Segment start, in seconds from the start of the episode. */
  startSec: number;
  /** Segment end, in seconds from the start of the episode. */
  endSec: number;
}

export interface SkipTimesInput {
  anilistMediaId: number;
  episode: number;
  /** Episode length in seconds, when known. Helps AniSkip pick matching timestamps. */
  episodeLengthSec?: number | null;
}
