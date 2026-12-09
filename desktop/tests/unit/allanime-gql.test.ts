import { createCipheriv, createHash } from "crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/main/electron-user-agent", () => ({ getElectronUserAgent: () => "TestUA" }));

const FALLBACK_KEY = Buffer.from(
  "8ae218aa46cdade3faf53276be7d5ff7cd8fc657efb0138965b701492bd90e64",
  "hex"
);

function encrypt(payload: unknown, key: Buffer, version = 1): string {
  const iv = Buffer.alloc(12, 7);
  const c = createCipheriv("aes-256-gcm", key, iv);
  const ct = Buffer.concat([c.update(JSON.stringify(payload), "utf8"), c.final()]);
  return Buffer.concat([Buffer.from([version]), iv, ct, c.getAuthTag()]).toString("base64");
}

const jsonRes = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, statusText: status === 400 ? "Bad Request" : "x" });

const FALLBACK_HASH = "670bbf38d0868f446e2346c1e956ca2c40c416e733ca248fd54e04f1c8b99145";

let mod: typeof import("@/main/ipc/stream-provider/stream-providers/allanime/allanime-gql");
const fetchMock = vi.fn();

beforeEach(async () => {
  vi.resetModules();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "info").mockImplementation(() => undefined);
  mod = await import("@/main/ipc/stream-provider/stream-providers/allanime/allanime-gql");
});

describe("normalizeAllAnimePayload", () => {
  it("passes through primitives and recurses arrays/objects", () => {
    expect(mod.normalizeAllAnimePayload(5)).toBe(5);
    expect(mod.normalizeAllAnimePayload(null)).toBeNull();
    expect(mod.normalizeAllAnimePayload([{ a: 1 }, "x"])).toEqual([{ a: 1 }, "x"]);
  });
  it("decrypts tobeparsed objects with the given key and merges", () => {
    const blob = encrypt({ episode: { sourceUrls: ["u"] } }, FALLBACK_KEY);
    expect(
      mod.normalizeAllAnimePayload({ data: { tobeparsed: blob }, x: 1 }, FALLBACK_KEY)
    ).toEqual({ data: { episode: { sourceUrls: ["u"] } }, x: 1 });
  });
  it("uses fallback key by default (crypto fallback path)", () => {
    const blob = encrypt({ ok: true }, FALLBACK_KEY);
    expect(mod.normalizeAllAnimePayload({ tobeparsed: blob })).toEqual({ ok: true });
  });
  it("falls back to the legacy static key when key auth fails", () => {
    const legacy = createHash("sha256").update("Xot36i3lK3:v1").digest();
    const blob = encrypt({ legacy: 1 }, legacy);
    expect(mod.normalizeAllAnimePayload({ tobeparsed: blob }, Buffer.alloc(32, 1))).toEqual({
      legacy: 1,
    });
  });
  it("stores non-object decrypted payload under data", () => {
    const blob = encrypt([1, 2], FALLBACK_KEY);
    expect(mod.normalizeAllAnimePayload({ tobeparsed: blob }, FALLBACK_KEY)).toEqual({
      data: [1, 2],
    });
  });
  it.each([
    ["too short", Buffer.alloc(5).toString("base64")],
    ["bad version", encrypt({ a: 1 }, FALLBACK_KEY, 2)],
    ["undecryptable", Buffer.concat([Buffer.from([1]), Buffer.alloc(40, 3)]).toString("base64")],
  ])("leaves payload (minus nothing) on %s without throwing", (_n, blob) => {
    const out = mod.normalizeAllAnimePayload({ tobeparsed: blob, keep: 1 }, FALLBACK_KEY) as Record<
      string,
      unknown
    >;
    expect(out.keep).toBe(1);
    expect(out.tobeparsed).toBe(blob);
  });
});

describe("allAnimeGql", () => {
  const siteFails = () => fetchMock.mockRejectedValueOnce(new Error("offline"));

  it("without hash: POSTs once and normalizes", async () => {
    fetchMock.mockResolvedValueOnce(jsonRes({ data: { shows: [] } }));
    const out = await mod.allAnimeGql({ s: 1 }, "query {}");
    expect(out).toEqual({ data: { shows: [] } });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.mkissa.net/api");
    expect(init.method).toBe("POST");
    expect(init.headers.Origin).toBeUndefined();
    expect(init.headers["User-Agent"]).toBe("TestUA");
    expect(JSON.parse(init.body).query).toBe("query {}");
  });
  it("throws on non-OK POST without hash (no retry)", async () => {
    fetchMock.mockResolvedValueOnce(jsonRes({}, 500));
    await expect(mod.allAnimeGql({}, "q")).rejects.toThrow(/allanime request failed: 500/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it("hash path: site crypto fetch fails -> fallback crypto, hash-only GET succeeds + decrypts", async () => {
    siteFails();
    const blob = encrypt({ episode: { episodeString: "1" } }, FALLBACK_KEY);
    fetchMock.mockResolvedValueOnce(jsonRes({ data: { tobeparsed: blob } }));
    const out = await mod.allAnimeGql<{ data: unknown }>({ v: 1 }, "q", "HASH");
    expect(out.data).toEqual({ episode: { episodeString: "1" } });
    const getUrl = new URL(fetchMock.mock.calls[1][0]);
    expect(getUrl.pathname).toBe("/api");
    expect(JSON.parse(getUrl.searchParams.get("extensions")!).persistedQuery.sha256Hash).toBe(
      "HASH"
    );
    expect(getUrl.searchParams.get("query")).toBeNull();
    expect(fetchMock.mock.calls[1][1].headers["x-build-id"]).toBe("177");
  });
  it("hash miss (PersistedQueryNotFound) retries with full query, then POST fallback", async () => {
    siteFails();
    fetchMock
      .mockResolvedValueOnce(jsonRes({ errors: [{ message: "PersistedQueryNotFound" }] }))
      .mockResolvedValueOnce(
        jsonRes({ errors: [{ extensions: { code: "PERSISTED_QUERY_NOT_FOUND" } }] })
      )
      .mockResolvedValueOnce(jsonRes({ data: { episode: { x: 1 } } }));
    const out = await mod.allAnimeGql({}, "q", FALLBACK_HASH);
    expect(out).toEqual({ data: { episode: { x: 1 } } });
    expect(new URL(fetchMock.mock.calls[2][0]).searchParams.get("query")).toContain("sourceUrls");
    const post = fetchMock.mock.calls[3][1];
    expect(post.method).toBe("POST");
    expect(JSON.parse(post.body).extensions.persistedQuery.sha256Hash).toBe(FALLBACK_HASH);
  });
  it("GET handles non-OK, bad JSON, network error then POST", async () => {
    siteFails();
    fetchMock
      .mockResolvedValueOnce(new Response("x", { status: 520 }))
      .mockResolvedValueOnce(new Response("not json", { status: 200 }))
      .mockResolvedValueOnce(jsonRes({ data: { tobeparsed: "zz" } }));
    // 3rd call is the POST result
    const out = await mod.allAnimeGql({}, "q", "H");
    expect(out).toBeTruthy();
    fetchMock.mockReset();
    siteFails();
    fetchMock.mockRejectedValueOnce(new Error("net")).mockRejectedValueOnce(new Error("net"));
    fetchMock.mockResolvedValueOnce(jsonRes({ data: { a: 1 } }));
    // crypto cache (60s fallback) is reused, so no site fetch is needed now
    fetchMock.mockReset();
    fetchMock
      .mockRejectedValueOnce(new Error("net"))
      .mockRejectedValueOnce(new Error("net"))
      .mockResolvedValueOnce(jsonRes({ data: { a: 1 } }));
    expect(await mod.allAnimeGql({}, "q", "H")).toEqual({ data: { a: 1 } });
  });
  it("400 on hash POST triggers a crypto refresh and one retry", async () => {
    siteFails();
    fetchMock
      .mockResolvedValueOnce(new Response("x", { status: 500 })) // GET hash-only
      .mockResolvedValueOnce(new Response("x", { status: 500 })) // GET with query
      .mockResolvedValueOnce(jsonRes({}, 400)); // POST -> 400
    siteFails(); // refresh fails -> fallback
    fetchMock
      .mockResolvedValueOnce(jsonRes({ data: { ok: 1 } })) // retry GET
      .mockResolvedValue(jsonRes({ data: { ok: 1 } }));
    expect(await mod.allAnimeGql({}, "q", "H")).toEqual({ data: { ok: 1 } });
  });
  it("400 with no hash is not retried", async () => {
    fetchMock.mockResolvedValueOnce(jsonRes({}, 400));
    await expect(mod.allAnimeGql({}, "q")).rejects.toThrow(/400/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("aa crypto scraping", () => {
  const MASK = "ab".repeat(32);
  const partB = Buffer.alloc(32, 5).toString("base64");
  const html = `<script>window.__aaCrypto = {"epoch":4000,"partB":"${partB}","switchAt":1,"graceMs":1}</script><script src="/_app/immutable/entry/app.abc.js"></script>`;
  const appJs = `deps:["../chunks/c1.js","../chunks/c2.js"]`;
  const chunkTpl =
    'const q=`\nquery($id:String!){ episode( x ) { sourceUrls } }`;window.__aaCrypto;const m="' +
    MASK +
    '";const b="42";';

  it("scrapes epoch, key (XOR), buildId and query hash from the site", async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === "https://mkissa.to/") return new Response(html);
      if (url.endsWith("app.abc.js")) return new Response(appJs);
      if (url.endsWith("c1.js")) return new Response("nothing here");
      if (url.endsWith("c2.js")) return new Response(chunkTpl);
      throw new Error(url);
    });
    const c = await mod.refreshAaCrypto();
    expect(c.epoch).toBe(4000);
    expect(c.mask).toBe(MASK);
    expect(c.buildId).toBe("42");
    expect(c.key).toEqual(Buffer.alloc(32, 5 ^ 0xab));
    expect(c.queryHash).toMatch(/^[0-9a-f]{64}$/);
    expect(await mod.getEpisodeEmbedQueryHash()).toBe(c.queryHash);
    expect((await mod.getEpisodeEmbedPersistedQuery()).query).toContain("sourceUrls");
  });
  it.each([
    ["no aaCrypto in html", "<html></html>"],
    ["bad epoch", `window.__aaCrypto = {"partB":"x"}`],
    ["no app bundle", `window.__aaCrypto = {"epoch":1,"partB":"${partB}"}`],
  ])("falls back when %s", async (_n, body) => {
    fetchMock.mockResolvedValue(new Response(body));
    const c = await mod.refreshAaCrypto();
    expect(c.epoch).toBe(2961);
    expect(c.buildId).toBe("177");
    expect(c.key).toEqual(FALLBACK_KEY);
  });
  it("falls back when no chunk has exactly one mask, or HTTP error", async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url === "https://mkissa.to/") return new Response(html);
      if (url.endsWith("app.abc.js")) return new Response(appJs);
      return new Response(`__aaCrypto ${MASK} ${"cd".repeat(32)}`);
    });
    expect((await mod.refreshAaCrypto()).epoch).toBe(2961);
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(new Response("x", { status: 503 }));
    expect((await mod.refreshAaCrypto()).epoch).toBe(2961);
  });
  it("caches within expiry and dedupes concurrent loads", async () => {
    fetchMock.mockResolvedValue(new Response("<html></html>"));
    await Promise.all([mod.getEpisodeEmbedQueryHash(), mod.getEpisodeEmbedQueryHash()]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await mod.getEpisodeEmbedQueryHash();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
