import { describe, expect, it } from "vitest";

import { ALL_STREAM_PROVIDER_NAMES } from "@/shared/stream-providers";
import type { AniListShowDetails, ShowSearchResult } from "@/shared/types";
import {
  ANILIST_TITLE_LANGUAGES,
  STREAM_PROVIDER_TITLE_LANGUAGES,
  TITLE_LANGUAGES,
  getStreamProviderTitleLanguages,
  isTitleLanguage,
  normalizeTitle,
  pickTitle,
} from "@/shared/utils/title";

const full = { english: "Frieren", romaji: "Sousou no Frieren", native: "葬送のフリーレン" };

describe("pickTitle", () => {
  it("returns the preferred language when present", () => {
    expect(pickTitle(full, "english")).toBe("Frieren");
    expect(pickTitle(full, "romaji")).toBe("Sousou no Frieren");
    expect(pickTitle(full, "native")).toBe("葬送のフリーレン");
  });

  it("defaults to English", () => {
    expect(pickTitle(full)).toBe("Frieren");
  });

  it("falls back preferred -> English -> Romaji -> Native", () => {
    expect(pickTitle({ english: "E", native: "N" }, "romaji")).toBe("E");
    expect(pickTitle({ romaji: "R", native: "N" }, "native")).toBe("N");
    expect(pickTitle({ romaji: "R", native: "N" }, "english")).toBe("R");
    expect(pickTitle({ native: "N" }, "english")).toBe("N");
    expect(pickTitle({ native: "N" }, "romaji")).toBe("N");
    expect(pickTitle({ english: "E" }, "native")).toBe("E");
    expect(pickTitle({ romaji: "R" }, "native")).toBe("R");
  });

  it("falls back to any other available name, then to the fallback argument", () => {
    expect(pickTitle({ english: null, userPreferred: "UP" }, "romaji")).toBe("UP");
    expect(pickTitle({ english: null }, "english", "provider-id")).toBe("provider-id");
    expect(pickTitle({ english: "E", userPreferred: "UP" }, "romaji")).toBe("E");
  });

  it("accepts both romaji spellings", () => {
    expect(pickTitle({ romanji: "Sousou no Frieren" }, "romaji")).toBe("Sousou no Frieren");
    expect(pickTitle({ romaji: "Sousou no Frieren" }, "romaji")).toBe("Sousou no Frieren");
    expect(pickTitle({ english: "E", romanji: "R" }, "romaji")).toBe("R");
    expect(pickTitle({ romanji: "R", native: "N" }, "english")).toBe("R");
  });

  it("treats empty, whitespace and null values as missing", () => {
    expect(pickTitle({ english: "", romanji: "  ", native: "N" }, "english")).toBe("N");
    expect(pickTitle({ english: null, romaji: null, native: null }, "romaji", "fb")).toBe("fb");
    expect(pickTitle({ english: "  Frieren  " })).toBe("Frieren");
  });

  it("accepts the app's provider and AniList title shapes", () => {
    const search: ShowSearchResult["title"] = { romanji: "Sousou no Frieren" };
    const anilist: NonNullable<AniListShowDetails["title"]> = {
      english: null,
      romaji: "Sousou no Frieren",
      native: "葬送のフリーレン",
      userPreferred: "Sousou no Frieren",
    };
    expect(pickTitle(search, "english")).toBe("Sousou no Frieren");
    expect(pickTitle(anilist, "native")).toBe("葬送のフリーレン");
  });

  it("handles empty and undefined input", () => {
    expect(pickTitle(undefined)).toBe("");
    expect(pickTitle(null, "native")).toBe("");
    expect(pickTitle({}, "romaji")).toBe("");
    expect(pickTitle(undefined, "english", "Untitled")).toBe("Untitled");
    expect(pickTitle({}, "english", "   ")).toBe("");
    expect(pickTitle({}, "english", null)).toBe("");
  });
});

describe("normalizeTitle", () => {
  it("maps romanji to romaji and drops empty values", () => {
    expect(normalizeTitle({ english: "E", romanji: "R", native: "" })).toEqual({
      english: "E",
      romaji: "R",
    });
  });

  it("prefers romaji over romanji when both are set", () => {
    expect(normalizeTitle({ romaji: "A", romanji: "B" })).toEqual({ romaji: "A" });
    expect(normalizeTitle({ romaji: " ", romanji: "B" })).toEqual({ romaji: "B" });
  });

  it("returns an empty object for missing input", () => {
    expect(normalizeTitle(undefined)).toEqual({});
    expect(normalizeTitle(null)).toEqual({});
  });
});

describe("title languages", () => {
  it("isTitleLanguage guards known values only", () => {
    for (const language of TITLE_LANGUAGES) expect(isTitleLanguage(language)).toBe(true);
    expect(isTitleLanguage("romanji")).toBe(false);
    expect(isTitleLanguage("")).toBe(false);
    expect(isTitleLanguage(undefined)).toBe(false);
  });

  it("lists supported languages for every stream provider", () => {
    for (const provider of ALL_STREAM_PROVIDER_NAMES) {
      const languages = getStreamProviderTitleLanguages(provider);
      expect(languages.length).toBeGreaterThan(0);
      expect(languages).toContain("english");
      expect(languages.every(isTitleLanguage)).toBe(true);
    }
    expect(Object.keys(STREAM_PROVIDER_TITLE_LANGUAGES).sort()).toEqual(
      [...ALL_STREAM_PROVIDER_NAMES].sort()
    );
  });

  it("matches the audit for the enabled providers and AniList", () => {
    expect(getStreamProviderTitleLanguages("allanime")).toEqual(["english", "romaji", "native"]);
    expect(getStreamProviderTitleLanguages("hianime")).toEqual(["english"]);
    expect(ANILIST_TITLE_LANGUAGES).toEqual(["english", "romaji", "native"]);
  });
});
