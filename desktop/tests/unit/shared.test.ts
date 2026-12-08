import { describe, expect, it } from "vitest";

import {
  convertAssToWebVtt,
  isAssSubtitleUrl,
  isWebVttSubtitleUrl,
} from "@/main/utils/ass-to-webvtt";
import {
  SEARCH_FILTER_ANY_VALUE,
  compactSearchFilters,
  defaultSearchFilterValues,
} from "@/shared/search-filters";
import {
  ALL_STREAM_PROVIDER_NAMES,
  getEnabledStreamProviders,
  isHistoryProviderDisabled,
  isStreamProviderEnabled,
  isStreamProviderName,
  resolveEnabledStreamProvider,
} from "@/shared/stream-providers";
import { formatDate } from "@/shared/utils/date";
import {
  filterHlsMasterToVariant,
  parseHlsVideoVariants,
  pickPreferredHlsVariant,
  sortHlsVariantsDescending,
} from "@/shared/utils/hls-master";
import { isHlsPlaylistUrl } from "@/shared/utils/hls-url";

const MASTER = `#EXTM3U
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",URI="audio.m3u8"
#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=640x360
360/index.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=2000000,RESOLUTION=1280x720
720/index.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=5000000,RESOLUTION=1920x1080
1080/index.m3u8
`;

describe("stream providers", () => {
  it("knows provider names", () => {
    expect(isStreamProviderName("hianime")).toBe(true);
    expect(isStreamProviderName("nope")).toBe(false);
    expect(isStreamProviderName(5)).toBe(false);
  });
  it("lists enabled providers only", () => {
    expect(getEnabledStreamProviders()).toEqual(["hianime", "allanime"]);
    expect(ALL_STREAM_PROVIDER_NAMES).toContain("senshi");
    expect(isStreamProviderEnabled("senshi")).toBe(false);
  });
  it("flags history entries of disabled providers", () => {
    expect(isHistoryProviderDisabled("senshi")).toBe(true);
    expect(isHistoryProviderDisabled("hianime")).toBe(false);
    expect(isHistoryProviderDisabled("bogus")).toBe(false);
  });
  it("resolves to value if enabled, else first enabled", () => {
    expect(resolveEnabledStreamProvider("allanime")).toBe("allanime");
    expect(resolveEnabledStreamProvider("senshi")).toBe("hianime");
    expect(resolveEnabledStreamProvider(undefined)).toBe("hianime");
  });
});

describe("search filters", () => {
  it("defaults to any or definition default", () => {
    expect(
      defaultSearchFilterValues([
        { key: "type", allLabel: "All", options: [] },
        { key: "sort", allLabel: "", options: [], defaultValue: "trending", required: true },
      ])
    ).toEqual({ type: SEARCH_FILTER_ANY_VALUE, sort: "trending" });
  });
  it("compacts empty/any/whitespace entries", () => {
    expect(compactSearchFilters(undefined)).toEqual({});
    expect(compactSearchFilters({ a: "any", b: " ", c: " tv ", d: "" })).toEqual({ c: "tv" });
  });
});

describe("hls utils", () => {
  it("detects playlist URLs", () => {
    expect(isHlsPlaylistUrl("https://x.com/a/master.m3u8?t=1")).toBe(true);
    expect(isHlsPlaylistUrl("https://x.com/a/seg1.ts")).toBe(false);
    expect(isHlsPlaylistUrl("rel/index.m3u8?x=1")).toBe(true);
    expect(isHlsPlaylistUrl("relative/seg.ts")).toBe(false);
  });
  it("parses variants with labels", () => {
    const v = parseHlsVideoVariants(MASTER);
    expect(v.map((x) => x.label)).toEqual(["360p", "720p", "1080p"]);
    expect(parseHlsVideoVariants("#EXT-X-STREAM-INF:BANDWIDTH=64000\nx.m3u8")[0].label).toBe(
      "64kbps"
    );
    expect(parseHlsVideoVariants("#EXT-X-STREAM-INF:FOO=1\nx.m3u8")[0].label).toBe("Auto");
    expect(parseHlsVideoVariants("#EXT-X-STREAM-INF:BANDWIDTH=1\n#comment\n")).toEqual([]);
  });
  it("sorts descending by height then bandwidth", () => {
    const s = sortHlsVideoVariantsHelper();
    expect(s.map((x) => x.height)).toEqual([1080, 720, 360]);
  });
  it("picks preferred variant", () => {
    const v = parseHlsVideoVariants(MASTER);
    expect(pickPreferredHlsVariant([])).toBeNull();
    expect(pickPreferredHlsVariant(v)?.height).toBe(720);
    expect(pickPreferredHlsVariant(v, 1000)?.height).toBe(720);
    expect(pickPreferredHlsVariant(v, 200)?.height).toBe(360);
    expect(pickPreferredHlsVariant([{ ...v[0], height: null }], 720)?.height).toBeNull();
  });
  it("filters master to a single variant", () => {
    const out = filterHlsMasterToVariant(MASTER, "1080/index.m3u8");
    expect(out).toContain("1080/index.m3u8");
    expect(out).not.toContain("360/index.m3u8");
    expect(out).toContain("TYPE=AUDIO");
    expect(filterHlsMasterToVariant(MASTER, null)).toContain("720/index.m3u8");
    expect(filterHlsMasterToVariant(MASTER, "https://cdn/x/720/index.m3u8")).toContain(
      "720/index.m3u8"
    );
    expect(filterHlsMasterToVariant("#EXTM3U\nseg.ts", "x")).toBe("#EXTM3U\nseg.ts");
    const single = "#EXT-X-STREAM-INF:BANDWIDTH=1\na.m3u8";
    expect(filterHlsMasterToVariant(single, "b")).toBe(single);
  });
});

function sortHlsVideoVariantsHelper() {
  return sortHlsVariantsDescending(parseHlsVideoVariants(MASTER).reverse());
}

describe("date", () => {
  it("formats Date and string in a locale", () => {
    expect(formatDate(new Date(2024, 0, 5))).toBe("1/5/2024");
    expect(formatDate(new Date(2024, 0, 5), "pt-BR")).toBe("05/01/2024");
    expect(formatDate("2024-06-15T12:00:00")).toBe("6/15/2024");
  });
});

describe("ass-to-webvtt", () => {
  it("detects subtitle URLs", () => {
    expect(isAssSubtitleUrl("https://x/a.ass?x=1")).toBe(true);
    expect(isAssSubtitleUrl("a.SSA#frag")).toBe(true);
    expect(isAssSubtitleUrl("https://x/a.vtt")).toBe(false);
    expect(isWebVttSubtitleUrl("https://x/a.vtt")).toBe(true);
    expect(isWebVttSubtitleUrl("rel/a.vtt?z")).toBe(true);
  });
  it("converts dialogue lines", () => {
    const ass = [
      "[Events]",
      "Dialogue: 0,0:00:01.50,0:00:03.00,Default,,0,0,0,,{\\i1}Hello\\Nworld, ok{\\i0}",
      "Dialogue: 0,0:00:04.5,1:02:03.25,Default,,0,0,0,,Two\\hwords",
      "Dialogue: 0,bad,0:00:03.00,Default,,0,0,0,,skipped",
      "Dialogue: 0,0:00:05.00,0:00:06.00,Default,,0,0,0,,{\\an8}",
      "Dialogue: too,few",
    ].join("\r\n");
    const out = convertAssToWebVtt(ass);
    expect(out).toContain("WEBVTT");
    expect(out).toContain("1\n00:00:01.500 --> 00:00:03.000\nHello\nworld, ok");
    expect(out).toContain("2\n00:00:04.500 --> 01:02:03.250\nTwo words");
    expect(out).not.toContain("skipped");
    expect(out.match(/-->/g)).toHaveLength(2);
  });
});
