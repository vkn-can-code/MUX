import { ipcMain } from "electron";

import type { SkipTimeKind, SkipTimesInput, SkipTimeSegment } from "@/shared/skip-times-types";

import { postAniListGraphql } from "../anilist/anilist-api";
import { SKIP_TIMES_GET_CHANNEL } from "./skip-times-channels";

const ANISKIP_API = "https://api.aniskip.com/v2/skip-times";

const MAL_ID_QUERY = `
  query ($id: Int) {
    Media(id: $id, type: ANIME) {
      idMal
    }
  }
`;

interface MalIdResponse {
  Media?: { idMal?: number | null } | null;
}

interface AniSkipResult {
  interval?: { startTime?: number; endTime?: number };
  skipType?: string;
  /** Length of the release these timestamps were submitted for, in seconds. */
  episodeLength?: number;
}

interface AniSkipResponse {
  found?: boolean;
  results?: AniSkipResult[];
}

/**
 * Largest difference (seconds) between the stream and the release the
 * timestamps were made for, for them to be trusted enough to skip
 * automatically. A bigger gap usually means extra footage somewhere (a logo,
 * a cold open, a preview), and if it's at the start every timestamp is off.
 */
const AUTO_SKIP_MAX_LENGTH_DIFF_SEC = 3;

/** AniList media id -> MAL id. Cached for the app session; null means "no mapping". */
const malIdCache = new Map<number, number | null>();

function isPositiveInt(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0;
}

async function resolveMalId(anilistMediaId: number): Promise<number | null> {
  if (malIdCache.has(anilistMediaId)) return malIdCache.get(anilistMediaId) ?? null;
  try {
    const data = await postAniListGraphql<MalIdResponse>(MAL_ID_QUERY, { id: anilistMediaId });
    const malId = data.Media?.idMal;
    const resolved = isPositiveInt(malId) ? malId : null;
    malIdCache.set(anilistMediaId, resolved);
    return resolved;
  } catch {
    // Do not cache network failures; a later episode may succeed.
    return null;
  }
}

function toKind(skipType: string | undefined): SkipTimeKind | null {
  switch (skipType) {
    case "op":
    case "mixed-op":
      return "intro";
    case "ed":
    case "mixed-ed":
      return "outro";
    case "recap":
      return "recap";
    default:
      return null;
  }
}

async function getSkipTimes(input: SkipTimesInput): Promise<SkipTimeSegment[]> {
  if (!input || !isPositiveInt(input.anilistMediaId) || !isPositiveInt(input.episode)) {
    return [];
  }

  const malId = await resolveMalId(input.anilistMediaId);
  if (malId == null) return [];

  const lengthSec =
    typeof input.episodeLengthSec === "number" && input.episodeLengthSec > 0
      ? Math.round(input.episodeLengthSec)
      : 0;

  const exact = await fetchSkipTimes(malId, input.episode, lengthSec, lengthSec);
  if (exact.length > 0 || lengthSec === 0) return exact;
  // Nothing submitted for this exact release length: fall back to any release,
  // still keeping only segments that fit inside this episode.
  return fetchSkipTimes(malId, input.episode, 0, lengthSec);
}

async function fetchSkipTimes(
  malId: number,
  episode: number,
  queryLengthSec: number,
  lengthSec: number
): Promise<SkipTimeSegment[]> {
  const params = new URLSearchParams();
  for (const type of ["op", "ed", "mixed-op", "mixed-ed", "recap"]) {
    params.append("types[]", type);
  }
  params.set("episodeLength", String(queryLengthSec));

  try {
    const res = await fetch(`${ANISKIP_API}/${malId}/${episode}?${params.toString()}`, {
      headers: { Accept: "application/json" },
    });
    // AniSkip answers 404 when no timestamps exist for the episode.
    if (!res.ok) return [];
    const json = (await res.json()) as AniSkipResponse;
    if (!json.found || !Array.isArray(json.results)) return [];

    // AniSkip can return several submissions per kind (other releases, "mixed"
    // variants). Keep one per kind: the one whose release length is closest to ours.
    const best = new Map<SkipTimeKind, { segment: SkipTimeSegment; lengthDiff: number }>();
    for (const result of json.results) {
      const kind = toKind(result.skipType);
      const start = result.interval?.startTime;
      const end = result.interval?.endTime;
      if (!kind || typeof start !== "number" || typeof end !== "number" || end <= start) {
        continue;
      }
      if (lengthSec > 0 && end > lengthSec + 5) continue;
      const lengthDiff =
        lengthSec > 0 && typeof result.episodeLength === "number"
          ? Math.abs(result.episodeLength - lengthSec)
          : Number.POSITIVE_INFINITY;
      // "mixed" intros and endings play over story scenes: never skipped unasked.
      const mixed = result.skipType === "mixed-op" || result.skipType === "mixed-ed";
      const autoSkip = !mixed && lengthDiff <= AUTO_SKIP_MAX_LENGTH_DIFF_SEC;
      const current = best.get(kind);
      if (!current || lengthDiff < current.lengthDiff) {
        best.set(kind, { segment: { kind, startSec: start, endSec: end, autoSkip }, lengthDiff });
      }
    }
    return [...best.values()]
      .map((b) => b.segment)
      .sort((a, b) => a.startSec - b.startSec);
  } catch {
    return [];
  }
}

export function addSkipTimesListeners() {
  ipcMain.handle(SKIP_TIMES_GET_CHANNEL, (_event, input: SkipTimesInput) => getSkipTimes(input));
}
