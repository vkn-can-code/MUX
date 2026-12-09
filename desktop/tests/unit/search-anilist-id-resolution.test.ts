import { afterEach, describe, expect, it, vi } from "vitest";

import { loadProviderAniListIds, searchResultAniListId } from "@/renderer/lib/anilist-title-cache";
import { resolveAniListMediaId } from "@/shared/utils/anilist-id";

function stubDetails(impl: (providerId: string) => unknown) {
  const getShowDetails = vi.fn((providerId: string) => Promise.resolve(impl(providerId)));
  vi.stubGlobal("window", { streamProvider: { getShowDetails } });
  return getShowDetails;
}

afterEach(() => vi.unstubAllGlobals());

describe("search AniList id resolution", () => {
  it("AniDB-style: slug id has no AniList id until provider details supply it", async () => {
    const show = { id: "some-slug", providerId: "12345" };
    expect(searchResultAniListId(show)).toBeNull();
    const get = stubDetails(() => ({ id: "12345", providerId: "12345", anilistId: "16498" }));
    const found: Record<string, number | null> = {};
    await loadProviderAniListIds(
      "anidb",
      ["12345"],
      (p, id) => (found[p] = id),
      () => false
    );
    expect(found["12345"]).toBe(16498);
    expect(get).toHaveBeenCalledWith("12345");
    // cached per provider + providerId
    await loadProviderAniListIds(
      "anidb",
      ["12345"],
      () => undefined,
      () => false
    );
    expect(get).toHaveBeenCalledTimes(1);
  });

  it("AnimePahe-style: native numeric id equal to providerId is never looked up as AniList", async () => {
    // Provider search now returns providerId as `id` when no AniList id exists.
    expect(searchResultAniListId({ id: "9876", providerId: "9876" })).toBeNull();
    stubDetails(() => ({ id: "9876", providerId: "9876" }));
    const found: Record<string, number | null> = {};
    await loadProviderAniListIds(
      "animepahe",
      ["9876"],
      (p, id) => (found[p] = id),
      () => false
    );
    expect(found["9876"]).toBeNull();
    expect(resolveAniListMediaId(undefined, "9876", { id: "9876", providerId: "9876" })).toBeNull();
  });

  it("limits concurrency to 3", async () => {
    let active = 0;
    let max = 0;
    vi.stubGlobal("window", {
      streamProvider: {
        getShowDetails: async () => {
          active++;
          max = Math.max(max, active);
          await new Promise((r) => setTimeout(r, 5));
          active--;
          return { id: "x", providerId: "x" };
        },
      },
    });
    const ids = Array.from({ length: 10 }, (_, i) => `c${i}`);
    await loadProviderAniListIds(
      "hianime",
      ids,
      () => undefined,
      () => false
    );
    expect(max).toBe(3);
  });
});
