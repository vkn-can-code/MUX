import i18next from "i18next";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { initI18n } from "@/renderer/helpers/i18n/i18n";
import { setAppLanguage, updateAppLanguage } from "@/renderer/helpers/i18n/language-helpers";
import { AVAILABLE_LANGUAGES } from "@/renderer/helpers/i18n/languages";
import en from "@/renderer/helpers/i18n/translations/en_US.json";
import pt from "@/renderer/helpers/i18n/translations/pt_BR.json";
import { forEachWithConcurrency } from "@/renderer/lib/for-each-with-concurrency";
import {
  readPlayerPreferences,
  updatePlayerPreferences,
  watchedRatio,
} from "@/renderer/lib/player-preferences";
import { cn } from "@/renderer/lib/utils";

function keys(o: Record<string, unknown>, p = ""): string[] {
  return Object.entries(o).flatMap(([k, v]) =>
    v && typeof v === "object" ? keys(v as Record<string, unknown>, `${p}${k}.`) : [`${p}${k}`]
  );
}

describe("i18n", () => {
  beforeEach(() => localStorage.clear());

  it("initialises with en-US and both languages", async () => {
    await initI18n();
    expect(i18next.language).toBe("en-US");
    expect(i18next.hasResourceBundle("pt-BR", "translation")).toBe(true);
    expect(AVAILABLE_LANGUAGES.map((l) => l.code)).toEqual(["en-US", "pt-BR"]);
  });
  it("switches language, persists it and sets <html lang>", async () => {
    await initI18n();
    await setAppLanguage("pt-BR", i18next);
    expect(localStorage.getItem("lang")).toBe("pt-BR");
    expect(document.documentElement.lang).toBe("pt-BR");
    expect(i18next.language).toBe("pt-BR");
    await setAppLanguage("en-US", i18next);
  });
  it("updateAppLanguage restores saved language, no-op otherwise", async () => {
    await initI18n();
    const spy = vi.spyOn(i18next, "changeLanguage");
    await updateAppLanguage(i18next);
    expect(spy).not.toHaveBeenCalled();
    localStorage.setItem("lang", "pt-BR");
    await updateAppLanguage(i18next);
    expect(i18next.language).toBe("pt-BR");
    await setAppLanguage("en-US", i18next);
  });
  it("pt_BR has every en_US key", () => {
    const missing = keys(en).filter((k) => !keys(pt).includes(k));
    expect(missing).toEqual([]);
  });
});

describe("misc lib", () => {
  it("cn merges tailwind classes", () => {
    expect(cn("p-2", "p-4", false && "x", "text-sm")).toBe("p-4 text-sm");
  });
  it("forEachWithConcurrency respects limit and covers all items", async () => {
    let active = 0;
    let max = 0;
    const seen: number[] = [];
    await forEachWithConcurrency([1, 2, 3, 4, 5, 6], 2, async (n) => {
      active++;
      max = Math.max(max, active);
      await new Promise((r) => setTimeout(r, 5));
      seen.push(n);
      active--;
    });
    expect(max).toBe(2);
    expect(seen.sort()).toEqual([1, 2, 3, 4, 5, 6]);
    await forEachWithConcurrency([], 3, async () => {
      throw new Error("never");
    });
    await forEachWithConcurrency([1], 0, async () => undefined);
  });
});

describe("player preferences", () => {
  beforeEach(() => localStorage.clear());
  it("returns defaults and migrates legacy autoplay key", () => {
    expect(readPlayerPreferences().autoplayNext).toBe(true);
    localStorage.setItem("oa:autoNextEpisode", "0");
    expect(readPlayerPreferences().autoplayNext).toBe(false);
  });
  it("persists updates, emits event, migrates anime4k names", () => {
    const handler = vi.fn();
    window.addEventListener("oa:player-preferences-change", handler);
    updatePlayerPreferences({ autoSkipIntro: true });
    expect(handler).toHaveBeenCalledTimes(1);
    expect(readPlayerPreferences().autoSkipIntro).toBe(true);
    localStorage.setItem("oa:playerPreferences", JSON.stringify({ anime4k: "light" }));
    expect(readPlayerPreferences().anime4k).toBe("sharpen");
    localStorage.setItem("oa:playerPreferences", JSON.stringify({ anime4k: "strong" }));
    expect(readPlayerPreferences().anime4k).toBe("upscale");
    localStorage.setItem("oa:playerPreferences", JSON.stringify({ anime4k: "zzz" }));
    expect(readPlayerPreferences().anime4k).toBe("off");
    window.removeEventListener("oa:player-preferences-change", handler);
  });
  it("falls back to defaults on corrupt JSON", () => {
    localStorage.setItem("oa:playerPreferences", "{bad");
    expect(readPlayerPreferences().watchedPercent).toBe(85);
  });
  it("watchedRatio validates range", () => {
    const base = readPlayerPreferences();
    expect(watchedRatio({ ...base, watchedPercent: 90 })).toBe(0.9);
    expect(watchedRatio({ ...base, watchedPercent: 10 })).toBe(0.85);
    expect(watchedRatio({ ...base, watchedPercent: NaN })).toBe(0.85);
    expect(watchedRatio()).toBe(0.85);
  });
});
