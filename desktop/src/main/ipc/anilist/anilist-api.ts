export const ANILIST_GRAPHQL_API = "https://graphql.anilist.co";

interface AniListGraphQlError {
  message?: string;
}

interface AniListGraphQlEnvelope<T> {
  data?: T;
  errors?: AniListGraphQlError[];
}

/** Retries for rate limits (429), server errors (5xx) and network drops. */
const MAX_RETRIES = 2;
const MAX_RETRY_DELAY_MS = 10_000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Honors AniList's Retry-After; otherwise exponential backoff with jitter. */
function retryDelayMs(attempt: number, res?: Response): number {
  const retryAfter = Number(res?.headers.get("Retry-After"));
  if (Number.isFinite(retryAfter) && retryAfter > 0) {
    return Math.min(retryAfter * 1000, MAX_RETRY_DELAY_MS);
  }
  return Math.min(500 * 2 ** attempt + Math.random() * 250, MAX_RETRY_DELAY_MS);
}

function isRetryableStatus(status: number): boolean {
  return status === 429 || status >= 500;
}

export async function postAniListGraphql<T>(
  query: string,
  variables: Record<string, unknown>,
  extraHeaders?: Record<string, string>
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try {
      res = await fetch(ANILIST_GRAPHQL_API, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          ...(extraHeaders ?? {}),
        },
        body: JSON.stringify({ query, variables }),
      });
    } catch (err) {
      // Network failure (offline, DNS, reset): retry, then surface the error.
      if (attempt < MAX_RETRIES) {
        await sleep(retryDelayMs(attempt));
        continue;
      }
      throw err;
    }

    if (!res.ok) {
      if (isRetryableStatus(res.status) && attempt < MAX_RETRIES) {
        await sleep(retryDelayMs(attempt, res));
        continue;
      }
      throw new Error(`AniList API error: ${res.status} ${res.statusText}`);
    }

    const json = (await res.json()) as AniListGraphQlEnvelope<T>;
    if (Array.isArray(json.errors) && json.errors.length > 0) {
      throw new Error(json.errors[0]?.message ?? "AniList query failed");
    }

    if (json.data === undefined) {
      throw new Error("AniList response missing data");
    }

    return json.data;
  }
}
