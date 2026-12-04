import { resolveProviderForAniListMedia } from "@/renderer/lib/anilist-helpers";
import type { DownloadHistoryRef, DownloadItem } from "@/shared/download-types";
import type { AniListShowDetails } from "@/shared/types";

/** Shows already looked up this session (matched or not), so each is tried once. */
const attempted = new Set<string>();

function normalize(title: string): string {
  return title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function titlesOf(show: AniListShowDetails): string[] {
  return [show.title?.english, show.title?.romaji, show.title?.userPreferred, show.title?.native]
    .filter((t): t is string => Boolean(t?.trim()))
    .map(normalize);
}

/**
 * The AniList show for a download title: only an exact (normalized) title match
 * among the top results, never a guess, so progress can't go to the wrong show.
 */
async function findAniListShow(showTitle: string): Promise<AniListShowDetails | null> {
  const wanted = normalize(showTitle);
  if (!wanted) return null;
  const { media } = await window.anilist.search({ search: showTitle, type: "ANIME", perPage: 5 });
  for (const candidate of media.slice(0, 5)) {
    if (!candidate.id) continue;
    const details = await window.anilist.getShowDetails(candidate.id);
    if (titlesOf(details).includes(wanted)) return { ...details, id: candidate.id };
  }
  return null;
}

/**
 * Downloads made before 1.1.2 don't record their show, so playing them offline
 * couldn't update Continue Watching or AniList. When online, match the show by
 * title once and link every download of it. Returns the linked fields for
 * `item`, or null when nothing was linked.
 */
export async function linkOlderDownload(
  item: DownloadItem
): Promise<Pick<DownloadItem, "anilistId" | "showId" | "history"> | null> {
  if (item.anilistId && item.history) return null;
  const key = item.showTitle.trim().toLowerCase();
  if (attempted.has(key) || !navigator.onLine) return null;
  attempted.add(key);

  try {
    const numericShowId = Number(item.showId);
    const show =
      Number.isInteger(numericShowId) && numericShowId > 0
        ? { ...(await window.anilist.getShowDetails(numericShowId)), id: numericShowId }
        : await findAniListShow(item.showTitle);
    if (!show?.id) return null;

    let history: DownloadHistoryRef | undefined;
    if (!item.history) {
      const resolved = await resolveProviderForAniListMedia({
        id: show.id,
        title: show.title,
        coverImage: show.coverImage,
      });
      if (resolved) {
        const provider = resolved.provider ?? (await window.streamProvider.getActiveProvider());
        history = {
          provider,
          episode: {
            id: String(show.id),
            providerId: resolved.providerId,
            title: {
              english: show.title?.english ?? undefined,
              romanji: show.title?.romaji ?? undefined,
              native: show.title?.native ?? undefined,
            },
            thumbnail: item.thumbnail ?? show.coverImage?.extraLarge ?? null,
            index: item.episodeIndex,
            mode: item.mode,
          },
        };
      }
    }

    await window.download.linkShow(item.showTitle, { anilistId: show.id, history });
    return {
      anilistId: item.anilistId ?? show.id,
      showId: item.showId ?? String(show.id),
      history: item.history ?? history,
    };
  } catch {
    // Offline or a source is down: try again next session.
    attempted.delete(key);
    return null;
  }
}
