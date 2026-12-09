import { type StreamProviderName, getEnabledStreamProviders } from "@/shared/stream-providers";
import type { AniListListMedia, AniListMediaListStatus } from "@/shared/types";
import { type TitleLanguage, pickTitle } from "@/shared/utils/title";

/** AniList descriptions often include `<br>`, `<i>`, etc. Strip tags for plain text UI. */
export function stripAniListDescription(html: string | null | undefined): string {
  if (!html) return "";
  return html
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function anilistMediaTitle(
  media: AniListListMedia,
  language: TitleLanguage = "english"
): string {
  return pickTitle(media.title, language, `Anime #${media.id}`);
}

export function anilistCoverUrl(media: AniListListMedia): string | null {
  return media.coverImage?.extraLarge ?? media.coverImage?.large ?? null;
}

export const ANILIST_LIST_STATUS_LABELS: Record<AniListMediaListStatus, string> = {
  CURRENT: "Watching",
  PLANNING: "Planning",
  COMPLETED: "Completed",
  REPEATING: "Rewatching",
  PAUSED: "Paused",
  DROPPED: "Dropped",
};

export const ANILIST_ADD_TO_LIST_OPTIONS: AniListMediaListStatus[] = [
  "CURRENT",
  "PLANNING",
  "COMPLETED",
  "REPEATING",
  "PAUSED",
  "DROPPED",
];

function normalizeTitle(title: string): string {
  return title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export interface ResolvedAniListSource {
  providerId: string;
  /** Set when the show was only found on a non-default source. */
  provider?: StreamProviderName;
}

/**
 * Finds a stream source for an AniList show, most reliable match first:
 * 1. the default source, matched by AniList id or exact title (tries every title);
 * 2. each other enabled source, same matching;
 * 3. last resort: a default-source result whose title contains the wanted title.
 * Never falls back to an unrelated first result.
 */
export async function resolveProviderForAniListMedia(
  media: AniListListMedia
): Promise<ResolvedAniListSource | null> {
  const titles = [
    media.title?.english,
    media.title?.romaji,
    media.title?.userPreferred,
    media.title?.native,
  ].filter((t, i, all): t is string => Boolean(t?.trim()) && all.indexOf(t) === i);
  if (titles.length === 0) return null;

  const active = await window.streamProvider.getActiveProvider();
  const order = [active, ...getEnabledStreamProviders().filter((p) => p !== active)];

  for (const provider of order) {
    try {
      const match = await window.streamProvider.resolveShow(provider, {
        anilistMediaId: media.id,
        titles,
      });
      if (match) {
        return provider === active
          ? { providerId: match.providerId }
          : { providerId: match.providerId, provider };
      }
    } catch {
      // This source is down: try the next one.
    }
  }

  try {
    const wanted = titles.map(normalizeTitle);
    const results = await window.streamProvider.search(titles[0]);
    const loose = results.find((r) =>
      [r.title.english, r.title.romanji, r.title.native].some((t) => {
        if (!t) return false;
        const n = normalizeTitle(t);
        return wanted.some((w) => w.length >= 4 && (n.includes(w) || w.includes(n)));
      })
    );
    if (loose) return { providerId: loose.providerId };
  } catch {
    // fall through
  }
  return null;
}

/** `/show/...` link for a resolved AniList show. */
export function showPathForResolved(mediaId: number, resolved: ResolvedAniListSource): string {
  const params = new URLSearchParams({ providerId: resolved.providerId });
  if (resolved.provider) params.set("provider", resolved.provider);
  return `/show/${mediaId}?${params.toString()}`;
}
