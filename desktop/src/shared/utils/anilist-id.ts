export function asPositiveInt(value: unknown): number | null {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(n) || n <= 0) return null;
  return n;
}

/** The slice of a provider's show details that can carry an AniList id. */
export type AniListIdSource = {
  id?: string | null;
  providerId?: string | null;
  anilistId?: string | null;
};

/**
 * Resolve an AniList media id from provider show details / route ids.
 * Never treat a provider-native id as AniList (e.g. anidb.app numeric ids collide).
 * Shared by the title screen and Search so they can't disagree.
 */
export function resolveAniListMediaId(
  animeId: string | undefined,
  providerId: string | undefined,
  streamDetails: AniListIdSource
): number | null {
  const fromExplicit = asPositiveInt(streamDetails.anilistId);
  if (fromExplicit != null) return fromExplicit;

  const streamId = asPositiveInt(streamDetails.id);
  if (streamId != null && streamDetails.id !== streamDetails.providerId) {
    return streamId;
  }

  const fromParam = asPositiveInt(animeId);
  if (fromParam != null && animeId !== providerId && animeId !== streamDetails.providerId) {
    return fromParam;
  }

  return null;
}
