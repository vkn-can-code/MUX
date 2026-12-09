import { describe, expect, it } from "vitest";

import {
  searchResultAniListId,
  searchResultDisplayTitle,
} from "@/renderer/lib/anilist-title-cache";
import type { ShowSearchResult } from "@/shared/types";
import {
  TITLE_LANGUAGES,
  type TitleLanguage,
  canonicalShowTitle,
  pickTitle,
} from "@/shared/utils/title";

const aniList = {
  english: "Attack on Titan",
  romaji: "Shingeki no Kyojin",
  native: "進撃の巨人",
};

/** The title-screen path (use-show-details + show-details-page). */
function titleScreen(streamName: string, al: typeof aniList | null, lang: TitleLanguage) {
  return pickTitle(canonicalShowTitle(al, streamName), lang, streamName);
}

describe("Search and title screen show the same title", () => {
  // English-only sources return a differently spelled provider title.
  const show: ShowSearchResult = {
    id: "16498",
    providerId: "hianime-xyz",
    title: { english: "Shingeki no Kyojin (TV)" },
    thumbnail: null,
  };

  it.each(TITLE_LANGUAGES)("matches for %s with an AniList match", (lang) => {
    expect(searchResultDisplayTitle(show, aniList, lang)).toBe(
      titleScreen(show.title.english ?? "", aniList, lang)
    );
  });

  it("uses AniList romaji/native instead of the English-only provider title", () => {
    expect(searchResultDisplayTitle(show, aniList, "romaji")).toBe("Shingeki no Kyojin");
    expect(searchResultDisplayTitle(show, aniList, "native")).toBe("進撃の巨人");
  });

  it("falls back to the provider title with no AniList match", () => {
    expect(searchResultDisplayTitle(show, null, "romaji")).toBe("Shingeki no Kyojin (TV)");
    expect(titleScreen("Shingeki no Kyojin (TV)", null, "romaji")).toBe("Shingeki no Kyojin (TV)");
  });

  it("never treats a provider-native id as an AniList id", () => {
    expect(searchResultAniListId(show)).toBe(16498);
    expect(searchResultAniListId({ id: "abc", providerId: "abc" })).toBeNull();
    expect(searchResultAniListId({ id: "55", providerId: "55" })).toBeNull();
  });
});
