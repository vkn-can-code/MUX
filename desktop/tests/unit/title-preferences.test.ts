import { beforeEach, describe, expect, it, vi } from "vitest";

import { anilistMediaTitle } from "@/renderer/lib/anilist-helpers";
import {
  availableTitleLanguages,
  downloadDisplayTitle,
  readTitlePreferences,
  updateTitlePreferences,
} from "@/renderer/lib/title-preferences";
import { TITLE_FALLBACK_ORDER, pickTitle } from "@/shared/utils/title";

describe("title preferences", () => {
  beforeEach(() => localStorage.clear());

  it("defaults to english", () => {
    expect(readTitlePreferences().titleLanguage).toBe("english");
  });

  it("persists, reads back and emits a change event", () => {
    const handler = vi.fn();
    window.addEventListener("oa:title-preferences-change", handler);
    updateTitlePreferences({ titleLanguage: "romaji" });
    expect(handler).toHaveBeenCalledTimes(1);
    expect(readTitlePreferences().titleLanguage).toBe("romaji");
    expect(JSON.parse(localStorage.getItem("oa:titlePreferences") ?? "{}")).toEqual({
      titleLanguage: "romaji",
    });
    window.removeEventListener("oa:title-preferences-change", handler);
  });

  it("ignores invalid stored values and corrupt JSON", () => {
    localStorage.setItem("oa:titlePreferences", JSON.stringify({ titleLanguage: "klingon" }));
    expect(readTitlePreferences().titleLanguage).toBe("english");
    localStorage.setItem("oa:titlePreferences", "{bad");
    expect(readTitlePreferences().titleLanguage).toBe("english");
  });

  it("offers all languages (AniList) for every provider", () => {
    expect(availableTitleLanguages("hianime")).toEqual(["english", "romaji", "native"]);
    expect(availableTitleLanguages()).toEqual(["english", "romaji", "native"]);
  });
});

describe("fallback order (design-spec §3)", () => {
  it("matches the spec for each preference", () => {
    expect(TITLE_FALLBACK_ORDER.english).toEqual(["english", "romaji", "native"]);
    expect(TITLE_FALLBACK_ORDER.romaji).toEqual(["romaji", "english", "native"]);
    expect(TITLE_FALLBACK_ORDER.native).toEqual(["native", "romaji", "english"]);
    const t = { english: "E", romaji: "R" };
    expect(pickTitle(t, "native")).toBe("R");
    expect(pickTitle({ english: "E", native: "N" }, "romaji")).toBe("E");
    expect(pickTitle({ romaji: "R", native: "N" }, "english")).toBe("R");
  });
});

describe("screen-level title mapping follows the preference", () => {
  const media = {
    id: 1,
    title: { english: "Attack on Titan", romaji: "Shingeki no Kyojin", native: "進撃の巨人" },
  };
  const searchResult = { english: "Attack on Titan", romanji: "Shingeki no Kyojin" };

  it("AniList lists (Bookmarks/Schedule/Home) and provider results (Search) agree", () => {
    for (const language of ["english", "romaji", "native"] as const) {
      updateTitlePreferences({ titleLanguage: language });
      const pref = readTitlePreferences().titleLanguage;
      expect(anilistMediaTitle(media as never, pref)).toBe(media.title[language]);
    }
    expect(pickTitle(searchResult, "romaji", "id")).toBe("Shingeki no Kyojin");
    expect(pickTitle(searchResult, "english", "id")).toBe("Attack on Titan");
    expect(pickTitle(searchResult, "native", "id")).toBe("Shingeki no Kyojin");
  });

  it("Downloads use stored variants and fall back to the saved single string", () => {
    const withVariants = {
      showTitle: "Attack on Titan",
      history: { episode: { title: media.title } },
    };
    expect(downloadDisplayTitle(withVariants, "native")).toBe("進撃の巨人");
    expect(downloadDisplayTitle({ showTitle: "Old Show" }, "native")).toBe("Old Show");
  });
});
