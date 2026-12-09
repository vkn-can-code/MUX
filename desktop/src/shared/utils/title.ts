/**
 * Shared, pure title-language helpers (NEX-14).
 *
 * Every screen used to pick a display title with its own ad-hoc chain, and the
 * romaji field is spelled two ways: stream providers / persisted data use
 * `romanji` (`ShowSearchResult`, `Episode`, downloads, watch party, history),
 * AniList data uses `romaji`. These helpers accept both shapes, so callers never
 * need to rename persisted data.
 *
 * API
 * - `TitleLanguage`             "english" | "romaji" | "native"
 * - `TITLE_LANGUAGES`           all languages, in default fallback order
 * - `isTitleLanguage(value)`    type guard (e.g. for a persisted setting)
 * - `normalizeTitle(title)`     -> `{ english?, romaji?, native? }` (trimmed, empty dropped,
 *                                 `romaji` wins over `romanji` when both are set)
 * - `pickTitle(title, preferred = "english", fallback?)` -> display string
 *     order: preferred -> English -> Romaji -> Native -> any other non-empty string
 *     field (e.g. AniList `userPreferred`) -> `fallback` -> "" (empty string)
 * - `STREAM_PROVIDER_TITLE_LANGUAGES` / `getStreamProviderTitleLanguages(provider)`
 *     which languages each stream source actually returns (see the
 *     `title-language-audit` document on NEX-14). Use it to explain or disable
 *     language options in the UI; `pickTitle` still falls back safely.
 * - `ANILIST_TITLE_LANGUAGES`   AniList (title screen metadata) returns all three.
 *
 * Example
 *   pickTitle(show.title, settings.titleLanguage, show.providerId)
 *   pickTitle(details.title, "romaji") // AniList shape works too
 */
import type { StreamProviderName } from "../stream-providers";

export type TitleLanguage = "english" | "romaji" | "native";

export const TITLE_LANGUAGES: readonly TitleLanguage[] = ["english", "romaji", "native"];

/** Any title object in the app: provider (`romanji`) or AniList (`romaji`, `userPreferred`). */
export type TitleInput = {
  english?: string | null;
  romaji?: string | null;
  /** Legacy spelling used by stream providers and persisted data. */
  romanji?: string | null;
  native?: string | null;
  /** AniList; used only after English/Romaji/Native (any other string field is too). */
  userPreferred?: string | null;
};

export type NormalizedTitle = Partial<Record<TitleLanguage, string>>;

export function isTitleLanguage(value: unknown): value is TitleLanguage {
  return typeof value === "string" && (TITLE_LANGUAGES as readonly string[]).includes(value);
}

function clean(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
}

/** Map either spelling onto `{ english, romaji, native }`, dropping empty values. */
export function normalizeTitle(title: TitleInput | null | undefined): NormalizedTitle {
  if (!title) return {};
  const out: NormalizedTitle = {};
  const english = clean(title.english);
  const romaji = clean(title.romaji) ?? clean(title.romanji);
  const native = clean(title.native);
  if (english) out.english = english;
  if (romaji) out.romaji = romaji;
  if (native) out.native = native;
  return out;
}

/** Per-preference fallback order (design-spec NEX-12 §3). */
export const TITLE_FALLBACK_ORDER: Record<TitleLanguage, readonly TitleLanguage[]> = {
  english: ["english", "romaji", "native"],
  romaji: ["romaji", "english", "native"],
  native: ["native", "romaji", "english"],
};

const KNOWN_KEYS = new Set(["english", "romaji", "romanji", "native"]);

/**
 * Pick a display title in the preferred language.
 * Order (per preference, see TITLE_FALLBACK_ORDER): English -> Romaji -> Native;
 * Romaji -> English -> Native; Native -> Romaji -> English; then any other non-empty string
 * field -> `fallback` -> "".
 */
export function pickTitle(
  title: TitleInput | null | undefined,
  preferred: TitleLanguage = "english",
  fallback?: string | null
): string {
  const normalized = normalizeTitle(title);
  const order = TITLE_FALLBACK_ORDER[preferred] ?? TITLE_FALLBACK_ORDER.english;
  for (const language of order) {
    const value = normalized[language];
    if (value) return value;
  }
  if (title) {
    for (const [key, value] of Object.entries(title)) {
      if (KNOWN_KEYS.has(key)) continue;
      const other = clean(value);
      if (other) return other;
    }
  }
  return clean(fallback) ?? "";
}

/**
 * The one canonical title for a show, used by the title screen AND Search so both show
 * the identical string. AniList titles win; the stream-source name only fills in (as
 * English) when AniList has no title at all, because sources can label romaji as English.
 */
export function canonicalShowTitle(
  aniListTitle: TitleInput | null | undefined,
  streamName?: string | null
): { english: string | null; romaji: string | null; native: string | null } {
  const n = normalizeTitle(aniListTitle);
  const hasAniList = Boolean(n.english || n.romaji || n.native);
  return {
    english: n.english ?? (hasAniList ? null : (clean(streamName) ?? null)),
    romaji: n.romaji ?? null,
    native: n.native ?? null,
  };
}

/**
 * Title languages each stream source returns in its search / recent results
 * (audit 2026-12-09, NEX-14 `title-language-audit`). A listed language may still be
 * missing on individual entries (e.g. AllAnime has no English name for some specials).
 */
export const STREAM_PROVIDER_TITLE_LANGUAGES: Record<StreamProviderName, readonly TitleLanguage[]> =
  {
    allanime: ["english", "romaji", "native"],
    // Site display title only; HiAnime itself shows romaji when it has no English name.
    hianime: ["english"],
    anidb: ["english"],
    animepahe: ["english"],
    animeparadise: ["english", "romaji", "native"],
    reanime: ["english", "romaji", "native"],
    senshi: ["english", "romaji"],
  };

/** AniList (show details / title screen metadata) returns all three languages. */
export const ANILIST_TITLE_LANGUAGES: readonly TitleLanguage[] = TITLE_LANGUAGES;

export function getStreamProviderTitleLanguages(
  provider: StreamProviderName
): readonly TitleLanguage[] {
  return STREAM_PROVIDER_TITLE_LANGUAGES[provider] ?? ["english"];
}
