import { AniListApiError, postAniListGraphql } from "@/main/ipc/anilist/anilist-api";

interface ViewerPayload {
  Viewer: {
    id: number;
    name?: string | null;
  } | null;
}

export type AniListViewerLookup =
  | { kind: "ok"; name: string }
  /** AniList rejected the token: it was revoked or has expired. */
  | { kind: "invalid-token" }
  /** Offline, AniList is down or rate limited: the token may still be fine. */
  | { kind: "unavailable" };

/** Who the token belongs to. Only an answer from AniList can say a token is bad. */
export async function lookupAniListViewer(accessToken: string): Promise<AniListViewerLookup> {
  const query = "query { Viewer { id name } }";
  try {
    const data = await postAniListGraphql<ViewerPayload>(
      query,
      {},
      { Authorization: `Bearer ${accessToken}` }
    );
    const name = data.Viewer?.name;
    // A working token always has a viewer.
    return typeof name === "string" && name.length > 0
      ? { kind: "ok", name }
      : { kind: "invalid-token" };
  } catch (err) {
    if (err instanceof AniListApiError && err.isAuthError) {
      return { kind: "invalid-token" };
    }
    return { kind: "unavailable" };
  }
}
