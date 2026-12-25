// When a source does not answer, StatCite may serve the last copy it read.
// Two halves, and the second is the one that matters: the copy is served, and
// nothing served from a copy can be mistaken for a fresh reading.

import { test } from "node:test";
import assert from "node:assert/strict";
import { handleRequest, type Env } from "../src/index.ts";
import { _clearMemCache, fetchJson } from "../src/core/upstream.ts";
import { dmMetadataBody, dmValuesBody, isDataMapperMetadataUrl, isDataMapperValuesUrl } from "./dm-fixtures.ts";
import { cacheCopyStore, copyDateOf, COPY_MAX_AGE_MS, COPY_MAX_CHARS } from "../src/core/copies.ts";

const env = { ASSETS: { fetch: async () => new Response("") }, BASE_URL: "https://statcite.test" } as unknown as Env;
const DAY = 24 * 3600 * 1000;
const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

const NAMES: Record<string, string> = { BRB: "Barbados", USA: "United States" };
function wbBody(url: string, value = 2.5) {
  const m = /\/country\/([^/]+)\/indicator\/([^?]+)/.exec(url)!;
  const rows = decodeURIComponent(m[2]).split(";").flatMap((id) =>
    ["2025", "2024", "2023"].map((date, i) => ({
      indicator: { id, value: `Series ${id}` }, country: { id: "X", value: NAMES[m[1]] ?? m[1] }, countryiso3code: m[1], date, value: value + i,
    })));
  return [{ page: 1, lastupdated: "2026-12-01" }, rows];
}
const bisBody = { data: { dataSets: [{ series: { "0:0": { observations: { "0": ["4.25"], "1": ["4"] } } } }], structure: { name: "Policy rates", dimensions: { observation: [{ values: [{ id: "2026-11" }, { id: "2026-12" }] }] } } } };

/** A Cache API stand-in that counts every call made to it. */
function fakeCache() {
  const entries = new Map<string, { body: string; headers: Record<string, string> }>();
  const pending: Promise<unknown>[] = [];
  const count = { match: 0, put: 0 };
  const cache = {
    async match(key: string) {
      count.match++;
      const e = entries.get(key);
      return e && new Response(e.body, { headers: e.headers });
    },
    async put(key: string, res: Response) {
      count.put++;
      entries.set(key, { body: await res.text(), headers: Object.fromEntries(res.headers) });
    },
  };
  const store = () => cacheCopyStore(cache, (p) => void pending.push(p));
  const settle = () => Promise.all(pending);
  /** Hold this body as if an earlier request had read it. */
  const keep = async (url: string, text: string, savedAt: number) => {
    const s = store();
    s.save(url, text, savedAt);
    s.flush();
    await settle();
  };
  return { entries, count, cache, store, settle, keep };
}
type Fake = ReturnType<typeof fakeCache>;

let hits: string[] = [];
function upstream(answer: (url: string) => Response | Promise<Response>) {
  _clearMemCache();
  hits = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    hits.push(url);
    return answer(url);
  }) as typeof fetch;
}
const healthy = (url: string) =>
  url.includes("api.worldbank.org") ? json(wbBody(url)) : url.includes("stats.bis.org") ? json(bisBody) : json({}, 404);
const down = () => json({ error: "down" }, 503);

async function get(path: string, c?: Fake) {
  const res = await handleRequest(new Request(`https://statcite.test${path}`), env, c?.store());
  await c?.settle();
  return { status: res.status, cc: res.headers.get("cache-control") ?? "", body: (await res.json()) as any };
}
/** Read `path` once while sources answer, then date every copy `ageMs` ago. */
async function seed(path: string, ageMs = 2 * DAY): Promise<Fake> {
  const c = fakeCache();
  upstream(healthy);
  const r = await get(path, c);
  assert.equal(r.status, 200, JSON.stringify(r.body).slice(0, 300));
  assert.equal(r.body.stored_copy, undefined, "a live answer is never marked as a copy");
  assert.ok(c.entries.size > 0, "a good reply was kept");
  for (const e of c.entries.values()) e.headers["x-statcite-saved-at"] = new Date(Date.now() - ageMs).toISOString();
  return c;
}

const POLICY = "/v1/indicator/policy_rate?country=USA";
const GROWTH = "/v1/indicator/gdp_growth?country=BRB";

for (const [path, who] of [[POLICY, "The BIS"], [GROWTH, "The World Bank"], ["/v1/series?id=worldbank/NY.GDP.MKTP.KD.ZG&country=BRB", "The World Bank"]] as const) {
  test(`${path}: a dead source is answered from the copy, dated and disclosed`, async () => {
    const c = await seed(path);
    const readOn = day(Date.now() - 2 * DAY);
    upstream(down);
    const r = await get(path, c);
    assert.equal(r.status, 200, JSON.stringify(r.body).slice(0, 300));
    assert.equal(r.body.stored_copy, true);
    assert.equal(r.body.citation.retrieved_at, readOn);
    assert.ok(r.body.citation.citation_text.includes(readOn), r.body.citation.citation_text);
    assert.ok(!JSON.stringify(r.body.citation).includes(day(Date.now())), "today's date appears nowhere in the citation");
    assert.ok(r.body.notes.some((n: string) => n.startsWith(`${who} did not answer`) && n.includes(readOn)), JSON.stringify(r.body.notes));
    assert.ok(r.body.limitations.some((l: any) => l.code === "stored_copy" && l.detail.includes(readOn)));
    assert.match(r.cc, /no-store/, "a copy must not outlive the outage in a shared cache");
    assert.equal(r.body.fallback_used, undefined, "the primary's own copy is not another source");
  });
}

test("CONTROL: the same outage with no copy, or no store, is an error as before", async () => {
  for (const c of [fakeCache(), undefined]) {
    upstream(down);
    const r = await get(POLICY, c);
    assert.equal(r.status, 502);
    assert.equal(hits.length, 3, "every attempt is made before giving up");
  }
});

test("CONTROL: a source that answers is always read live, and refreshes the copy", async () => {
  const c = await seed(GROWTH);
  upstream((u) => json(wbBody(u, 9)));
  const r = await get(GROWTH, c);
  assert.equal(r.body.stored_copy, undefined);
  assert.equal(r.body.citation.retrieved_at, day(Date.now()));
  assert.equal(r.body.observations.at(-1).value, 9);
  assert.equal(c.count.match, 0, "the copy is not even looked up");
  assert.ok([...c.entries.values()].every((e) => JSON.parse(e.body)[1][0].value === 9));
});

test("a definitive refusal is an answer, so no copy stands in for it", async () => {
  const c = await seed(POLICY);
  upstream(() => json({ error: "gone" }, 404));
  const r = await get(POLICY, c);
  assert.notEqual(r.status, 200);
  assert.equal(c.count.match, 0);
});

test("a copy past the age limit, dated in the future or undated is never served", async () => {
  for (const stamp of [new Date(Date.now() - COPY_MAX_AGE_MS - 60_000).toISOString(), new Date(Date.now() + DAY).toISOString(), "yesterday", ""]) {
    const c = await seed(POLICY);
    for (const e of c.entries.values()) e.headers["x-statcite-saved-at"] = stamp;
    upstream(down);
    assert.equal((await get(POLICY, c)).status, 502, stamp);
  }
  const c = await seed(POLICY, COPY_MAX_AGE_MS - 60_000);
  upstream(down);
  assert.equal((await get(POLICY, c)).status, 200, "just inside the limit");
});

test("a 200 that carries no data never replaces a good copy", async () => {
  const c = await seed(GROWTH);
  const before = JSON.stringify([...c.entries]);
  for (const bad of [[{ message: [{ id: "120", key: "Invalid value", value: "x" }] }], [{ page: 1 }, []], [{ page: 1 }, null], {}]) {
    upstream((u) => (u.includes("worldbank") ? json(bad) : json({}, 404)));
    await get(GROWTH, c);
    assert.equal(JSON.stringify([...c.entries]), before);
  }
});

test("a copy made from an edge-cached reply is dated when the source sent it", async () => {
  const c = fakeCache();
  upstream((u) => json(wbBody(u), 200, { age: String(5 * 3600) }));
  await get(GROWTH, c);
  const at = Date.parse([...c.entries.values()][0].headers["x-statcite-saved-at"]);
  assert.ok(Math.abs(Date.now() - 5 * 3600 * 1000 - at) < 5000);
});

test("verify judges against a copy and says so in the explanation, whatever the verdict", async () => {
  const c = await seed(GROWTH);
  const readOn = day(Date.now() - 2 * DAY);
  for (const [value, period, verdict] of [[2.5, "2025", "match"], [40, "2025", "mismatch"]] as const) {
    upstream(down);
    const r = await get(`/v1/verify?indicator=gdp_growth&country=BRB&period=${period}&value=${value}`, c);
    assert.equal(r.body.verdict, verdict);
    assert.equal(r.body.stored_copy, true);
    assert.ok(r.body.explanation.includes(`copy StatCite read on ${readOn}`), r.body.explanation);
    assert.ok(!r.body.notes.some((n: string) => n.includes("reflects the source's current published figure")));
    assert.match(r.cc, /no-store/);
  }
  upstream(healthy);
  const live = await get("/v1/verify?indicator=gdp_growth&country=BRB&period=2025&value=2.5", c);
  assert.equal(live.body.stored_copy, undefined);
  assert.ok(!live.body.explanation.includes("copy StatCite read"));
});

for (const path of ["/v1/snapshot/BRB", "/v1/compare?indicator=gdp_growth&country=BRB", "/v1/inflation?amount=100&from_year=2023&to_year=2025&country=BRB"]) {
  test(`${path} discloses a copy and is not cached`, async () => {
    const c = await seed(path);
    const readOn = day(Date.now() - 2 * DAY);
    upstream(down);
    const r = await get(path, c);
    assert.equal(r.status, 200, JSON.stringify(r.body).slice(0, 300));
    const row = path.includes("compare") ? r.body.results.find((x: any) => x.ok) : r.body;
    assert.equal(row.stored_copy, true);
    const citation = path.includes("snapshot") ? r.body.indicators[0].citation : row.citation;
    assert.equal(citation.retrieved_at, readOn);
    assert.ok(r.body.notes.some((n: string) => n.includes(`read from it on ${readOn}`)), JSON.stringify(r.body.notes));
    assert.match(r.cc, /no-store/);
  });
}

test("one stored copy among live answers is enough to keep a snapshot or a comparison out of shared caches", async () => {
  const weo = "World Economic Outlook (April 2026)";
  const imf = (url: string) => {
    const headers = { "content-type": "application/json" };
    if (isDataMapperMetadataUrl(url)) return new Response(dmMetadataBody({ GGXWDG_NGDP: { label: "Debt", source: weo, dataset: "WEO" }, NGDP_RPCH: { label: "Growth", source: weo, dataset: "WEO" } }), { headers });
    const code = url.includes("GGXWDG_NGDP") ? "GGXWDG_NGDP" : "NGDP_RPCH";
    return isDataMapperValuesUrl(url, code) ? new Response(dmValuesBody(code, { BRB: { "2024": 3, "2025": 2.5 } }), { headers }) : undefined;
  };
  for (const path of ["/v1/snapshot/BRB", "/v1/compare?indicator=population&country=BRB"]) {
    const c = fakeCache();
    const ok = (u: string) => imf(u) ?? healthy(u);
    upstream(ok);
    const live = await get(path, c);
    assert.match(live.cc, /max-age=[1-9]/, `control: ${path} is cached when every source answers`);
    upstream((u) => (u.includes("worldbank") ? down() : ok(u)));
    const r = await get(path, c);
    assert.equal(r.body.sources_unavailable, undefined);
    assert.ok(JSON.stringify(r.body).includes('"stored_copy":true'));
    assert.match(r.cc, /no-store/, path);
  }
});

test("a claim about a year the copy does not hold goes to the next source, and is never told there is no figure", async () => {
  const c = await seed(GROWTH);
  const path = "/v1/verify?indicator=gdp_growth&country=BRB&period=2019&value=2.5";
  upstream(down);
  const none = await get(path, c);
  assert.equal(none.status, 502);
  assert.doesNotMatch(JSON.stringify(none.body), /No official observation/);
  upstream((u) =>
    u.includes("worldbank") ? down()
    : isDataMapperMetadataUrl(u) ? new Response(dmMetadataBody({ NGDP_RPCH: { label: "Growth", source: "World Economic Outlook (April 2026)", dataset: "WEO" } }))
    : isDataMapperValuesUrl(u, "NGDP_RPCH") ? new Response(dmValuesBody("NGDP_RPCH", { BRB: { "2019": 0.7, "2020": -15 } }))
    : json({}, 404));
  const r = await get(path, c);
  assert.equal(r.body.official_value, 0.7);
  assert.equal(r.body.verdict, "cannot_verify", "another source's figure is indicative only");
  assert.equal(r.body.fallback_used, true);
});

test("a cache that fails, on read or write, changes nothing for the caller", async () => {
  const broken = cacheCopyStore({ match: () => Promise.reject(new Error("no cache")), put: () => { throw new Error("no cache"); } }, () => {});
  upstream(healthy);
  assert.equal((await handleRequest(new Request(`https://statcite.test${GROWTH}`), env, broken)).status, 200);
  upstream(down);
  assert.equal((await handleRequest(new Request(`https://statcite.test${POLICY}`), env, broken)).status, 502);
});

test("a URL carrying a key, and an oversized body, are never stored", async () => {
  const c = fakeCache();
  const s = c.store();
  s.save("https://x.test/a?API_KEY=1", "{}", Date.now());
  s.save("https://x.test/b", "x".repeat(COPY_MAX_CHARS + 1), Date.now());
  s.save("https://x.test/c", "{}", Date.now());
  assert.equal(c.count.put, 0, "nothing is written before the answer is ready");
  s.flush();
  await c.settle();
  assert.deepEqual([...c.entries.keys()].map((k) => new URL(k).searchParams.get("u")), ["https://x.test/c"]);
});

// ——— the wait for a slow source ———

const URL_ = "https://slow.test/a";
const later = (ms: number, res: () => Response) => new Promise<Response>((r) => setTimeout(() => r(res()), ms));
const holds = () => true;

test("a slow first request is left running and its answer is used", async () => {
  let n = 0;
  upstream(() => (++n === 1 ? later(120, () => json({ from: 1 })) : new Promise<Response>(() => {})));
  assert.deepEqual(await fetchJson(URL_, { timeoutMs: 30, patienceMs: 2000 }), { from: 1 });
  assert.ok(n >= 2 && n <= 3, String(n));
});

test("a quick 503 or a network error to the second request does not beat the slow first one", async () => {
  for (const second of [() => down(), () => Promise.reject(new TypeError("reset"))]) {
    let n = 0;
    upstream(() => (++n === 1 ? later(120, () => json({ from: 1 })) : second()));
    assert.deepEqual(await fetchJson(URL_, { timeoutMs: 30, patienceMs: 2000 }), { from: 1 });
  }
});

test("patience ends: three requests that never answer fail at the limit", async () => {
  upstream(() => new Promise<Response>(() => {}));
  const t0 = Date.now();
  await assert.rejects(fetchJson(URL_, { timeoutMs: 30, patienceMs: 200 }), /Failed to reach upstream/);
  const took = Date.now() - t0;
  assert.ok(took >= 180 && took < 1500, `${took} ms`);
  assert.equal(hits.length, 3);
});

test("a copy in hand is served at the first timeout rather than waiting on", async () => {
  const c = fakeCache();
  await c.keep(URL_, '{"from":"copy"}', Date.now() - DAY);
  upstream(() => new Promise<Response>(() => {}));
  const t0 = Date.now();
  const d = await fetchJson(URL_, { timeoutMs: 30, patienceMs: 5000, copies: { store: c.store(), holds } });
  assert.deepEqual(d, { from: "copy" });
  assert.equal(day(copyDateOf(d)!.getTime()), day(Date.now() - DAY));
  assert.ok(Date.now() - t0 < 2000);
  assert.equal(hits.length, 1);
});

test("a caller that did not ask for copies is never handed one, even by joining a caller that did", async () => {
  const c = fakeCache();
  await c.keep(URL_, '{"from":"copy"}', Date.now() - DAY);
  upstream(down);
  const [withCopy, without] = await Promise.allSettled([
    fetchJson(URL_, { copies: { store: c.store(), holds } }),
    fetchJson(URL_),
  ]);
  assert.equal(withCopy.status, "fulfilled");
  assert.equal(without.status, "rejected");
  // Nor from memory afterwards: a copy is not a reading of the source.
  await assert.rejects(fetchJson(URL_));
});

test("/v1/status asks the World Bank for a series, not for a page its edge always holds", async () => {
  upstream((u) => (/\/v2\/country\/USA\?/.test(u) ? json([{}, []]) : u.includes("worldbank") ? down() : json({})));
  const r = await get("/v1/status");
  assert.equal(r.body.upstreams.worldbank.ok, false);
  assert.equal(r.body.status, "degraded");
});
