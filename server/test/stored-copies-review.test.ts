// Stored copies, the cases a review of 1.18.0 found before it shipped. Each one
// was a real answer the service gave: an absence stated from a copy, a good copy
// overwritten by nulls, a slow source that never refreshed its copy, a batch over
// the subrequest limit. test/stored-copies.test.ts covers the ordinary outage.

import { test, mock } from "node:test";
import assert from "node:assert/strict";
import worker, { handleRequest, type Env } from "../src/index.ts";
import { _clearMemCache, _setRetryDelayScale, claimsWaiting, fetchJson } from "../src/core/upstream.ts";
import { cacheCopyStore, COPY_MAX_AGE_MS, COPY_MAX_CHARS, COPY_MISSES_PER_REQUEST, COPY_REFRESHES_PER_REQUEST, COPY_SAVES_PER_REQUEST } from "../src/core/copies.ts";
import { getIndicator } from "../src/core/series.ts";
import { fetchWbMulti, fetchWbSeries } from "../src/adapters/worldbank.ts";
import { dmMetadataBody, dmValuesBody, isDataMapperMetadataUrl, isDataMapperValuesUrl } from "./dm-fixtures.ts";

const env = { ASSETS: { fetch: async () => new Response("") }, BASE_URL: "https://statcite.test" } as unknown as Env;
const DAY = 24 * 3600 * 1000;
const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const json = (body: unknown, status = 200) => new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const down = () => json({ error: "down" }, 503);

type Values = Record<string, number | null>;
const PLAIN: Values = { "2025": 2.5, "2024": 3.5, "2023": 4.5 };
const NULLS: Values = { "2025": null, "2024": null, "2023": null };
function wb(url: string, values: Values = PLAIN) {
  const m = /\/country\/([^/]+)\/indicator\/([^?]+)/.exec(url)!;
  const rows = decodeURIComponent(m[2]).split(";").flatMap((id) =>
    Object.entries(values).map(([date, value]) => ({ indicator: { id, value: id }, country: { id: "X", value: "Barbados" }, countryiso3code: m[1], date, value })));
  return json([{ page: 1 }, rows]);
}
const sdmx = (observations: Record<string, string[]> = { "0": ["4.25"], "1": ["4"] }) =>
  json({ data: { dataSets: [{ series: { "0:0": { observations } } }], structure: { name: "Rates", dimensions: { observation: [{ values: [{ id: "2026-11" }, { id: "2026-12" }] }] } } } });
const dbn = (url: string, value: Array<number | string> = [5.5, 6.5, 7.5]) => {
  const [dataset, code] = decodeURIComponent(new URL(url).pathname).split("/").slice(-2);
  return json({ provider: { name: "IMF" }, dataset: { code: dataset, name: "WEO" }, series: { docs: [{ "@frequency": "annual", dataset_code: dataset, dataset_name: "WEO", provider_code: "IMF", series_code: code, series_name: code, period: ["2022", "2023", "2024"], value }] } });
};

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
  const age = (ms: number) => { for (const e of entries.values()) e.headers["x-statcite-saved-at"] = new Date(Date.now() - ms).toISOString(); };
  const settle = async () => { while (pending.length) await pending.shift(); };
  const store = () => cacheCopyStore(cache, (p) => void pending.push(p));
  /** Hold this body as if an earlier request had read it. */
  const keep = async (url: string, text: string, savedAt = Date.now() - DAY) => {
    const s = store();
    s.save(url, text, savedAt);
    s.flush();
    await settle();
  };
  return { entries, count, cache, age, settle, store, keep };
}
type Fake = ReturnType<typeof fakeCache>;

let hits: string[] = [];
function upstream(answer: (url: string, n: number) => Response | Promise<Response>) {
  _clearMemCache();
  hits = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    hits.push(url);
    return answer(url, hits.length);
  }) as typeof fetch;
}
const isWb = (u: string) => u.includes("api.worldbank.org");
const isDbn = (u: string) => u.includes("db.nomics.world");
const WEO = "World Economic Outlook (April 2026)";
/** The DataMapper, publishing `values` for BRB under every code asked of it. */
function imf(url: string, values: Record<string, number>): Response | undefined {
  if (isDataMapperMetadataUrl(url)) return json(dmMetadataBody(Object.fromEntries(["GGXWDG_NGDP", "NGDP_RPCH", "BCA_NGDPD"].map((c) => [c, { label: c, source: WEO, dataset: "WEO" as const }]))));
  const code = url.split("/").pop()!;
  return isDataMapperValuesUrl(url, code) ? json(dmValuesBody(code, { BRB: values })) : undefined;
}
const healthy = (u: string) => (isWb(u) ? wb(u) : u.includes("stats.bis.org") || u.includes("ecb.europa.eu") ? sdmx() : isDbn(u) ? dbn(u) : json({}, 404));

async function call(path: string, c?: Fake, init?: RequestInit) {
  const res = await handleRequest(new Request(`https://statcite.test${path}`, init), env, c?.store());
  await c?.settle();
  return { status: res.status, cc: res.headers.get("cache-control") ?? "", body: (await res.json()) as any };
}
async function seeded(path: string, answer: (u: string) => Response = healthy): Promise<Fake> {
  const c = fakeCache();
  upstream(answer);
  await call(path, c);
  assert.ok(c.entries.size > 0, `nothing was kept for ${path}`);
  c.age(2 * DAY);
  return c;
}
const claimsOf = (claims: unknown[]): RequestInit => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ claims }) });

// ——— a copy cannot say what the source publishes ———

test("a window the copy does not reach is an outage, not a statement about the source", async () => {
  const cases: Array<[string, number]> = [
    ["/v1/indicator/population?country=BRB&start_year=2026", 502],
    ["/v1/series?id=worldbank/SP.POP.TOTL&country=BRB&start_year=2026", 502],
    ["/v1/inflation?amount=1&from_year=2023&to_year=2026&country=BRB", 502],
  ];
  for (const [path, status] of cases) {
    const c = await seeded(path.replace("start_year=2026", "start_year=2023").replace("to_year=2026", "to_year=2025"));
    upstream(down);
    const r = await call(path, c);
    assert.equal(r.status, status, path);
    const text = JSON.stringify(r.body);
    assert.match(text, /did not answer/, path);
    assert.doesNotMatch(text, /Published data exists|no_published_data":true|covers 2023/, path);
    // The control: the same question of a live source is a fact about its coverage.
    upstream(healthy);
    const live = await call(path, c);
    assert.ok(live.status >= 400 && live.status < 500, `${path} live gave ${live.status}`);
  }
});

test("a comparison row whose copy misses the year is an error row, and is not cached", async () => {
  const c = await seeded("/v1/compare?indicator=population&country=BRB&period=2025", (u) => wb(u));
  upstream(down);
  const r = await call("/v1/compare?indicator=population&country=BRB&period=2030", c);
  assert.equal(r.body.results[0].ok, false);
  assert.equal(r.body.results[0].no_published_data, undefined);
  assert.match(r.cc, /no-store/);
});

test("a fallback after a copy that falls short is transient, so a claim is not judged on it", async () => {
  const path = "/v1/indicator/gdp_growth?country=BRB&start_year=2026";
  const c = await seeded("/v1/indicator/gdp_growth?country=BRB");
  upstream((u) => (isWb(u) ? down() : (imf(u, { "2026": 1.5, "2027": 1.6 }) ?? json({}, 404))));
  const r = await call(path, c);
  assert.equal(r.body.fallback_reason, "transient", JSON.stringify(r.body).slice(0, 400));
});

test("a reply with no value in it never replaces a copy that has one", async () => {
  const cases: Array<[string, (u: string) => Response]> = [
    ["/v1/series?id=worldbank/SP.POP.TOTL&country=BRB", (u) => wb(u, NULLS)],
    ["/v1/indicator/policy_rate?country=USA", () => sdmx({})],
    ["/v1/indicator/policy_rate?country=USA", () => sdmx({ "0": [""] })],
    ["/v1/series?id=dbnomics/IMF/WEO:2019-04/BRB.NGDP_RPCH.pcent_change", (u) => dbn(u, ["NA", "NA", "NA"])],
  ];
  for (const [path, empty] of cases) {
    const c = await seeded(path);
    const before = JSON.stringify([...c.entries]);
    upstream(empty);
    await call(path, c);
    assert.equal(JSON.stringify([...c.entries]), before, path);
    upstream(down);
    assert.equal((await call(path, c)).body.stored_copy, true, path);
  }
});

test("a stored body that would not pass today's checks is not served", async () => {
  const url = "https://x.test/a";
  for (const [body, opts] of [
    ['{"v":1}', { validate: (d: any) => d.v === 2, holds: () => true }],
    ['{"v":1}', { validate: undefined, holds: (d: any) => d.v === 2 }],
    ["<html>", { validate: undefined, holds: () => true }],
  ] as const) {
    const c = fakeCache();
    await c.keep(url, body);
    upstream(down);
    await assert.rejects(fetchJson(url, { validate: opts.validate, copies: { store: c.store(), holds: opts.holds } }), /503/);
  }
});

// ——— one story per response ———

test("a copy is never described as the source answering, and its age is judged from the day it was read", async () => {
  const y = new Date(Date.now() - 2 * DAY).getUTCFullYear();
  const old = (last: number) => (u: string) => (isWb(u) ? wb(u, { [last]: 1.5, [last - 1]: 2.5 }) : json({}, 404));
  const path = "/v1/indicator/current_account_gdp?country=BRB&latest_only=true";
  const c = await seeded(path, old(y - 6));
  upstream(down);
  const r = await call(path, c);
  const codes = r.body.limitations.map((l: any) => l.code);
  assert.ok(codes.includes("stored_copy") && codes.includes("stale_primary"), codes.join());
  assert.doesNotMatch(JSON.stringify(r.body.limitations), /primary source answered/);

  // Read in one year and served in the next: three years behind when it was read.
  const c2 = await seeded(path, old(y - 3));
  upstream(down);
  const s = await getIndicator({ now: () => new Date(Date.UTC(y + 1, 0, 2)), baseUrl: "https://statcite.test", copies: c2.store() } as any, "current_account_gdp", "BRB", { limit: 1 });
  assert.equal(s.stored_copy, true);
  assert.equal(s.stale_primary, undefined);
  assert.ok(!s.limitations!.some((l) => l.code === "stale_latest"));
});

for (const [path, who] of [
  ["/v1/series?id=dbnomics/IMF/WEO:2019-04/BRB.NGDP_RPCH.pcent_change", "DBnomics"],
  ["/v1/indicator/fiscal_balance_gdp?country=BRB", "DBnomics"],
  ["/v1/indicator/euro_area_hicp?country=EMU", "The ECB"],
] as const) {
  test(`${path}: a copy is dated and named`, async () => {
    const c = await seeded(path);
    const readOn = day(Date.now() - 2 * DAY);
    upstream((u) => (isDbn(u) || u.includes("ecb.europa.eu") ? down() : json({}, 404)));
    const r = await call(path, c);
    assert.equal(r.body.stored_copy, true, JSON.stringify(r.body).slice(0, 300));
    assert.equal(r.body.citation.retrieved_at, readOn);
    assert.ok(r.body.notes.some((n: string) => n.startsWith(`${who} did not answer`) && n.includes(readOn)), JSON.stringify(r.body.notes));
    assert.match(r.cc, /no-store/);
  });
}

test("a snapshot whose only copy is the debt figure says so", async () => {
  const answer = (u: string) => (isWb(u) ? wb(u) : isDbn(u) ? dbn(u) : json({}, 404));
  const c = await seeded("/v1/snapshot/BRB", answer);
  upstream((u) => (isDbn(u) ? down() : answer(u)));
  const r = await call("/v1/snapshot/BRB", c);
  assert.equal(r.body.stored_copy, true);
  const debt = r.body.indicators.find((i: any) => i.indicator === "govt_debt_gdp");
  assert.equal(debt.citation.retrieved_at, day(Date.now() - 2 * DAY));
  assert.ok(r.body.notes.some((n: string) => n.startsWith("Government debt: ") && n.includes(debt.citation.retrieved_at)));
  assert.match(r.cc, /no-store/);
});

test("a snapshot gap filled from the IMF is not blamed on the World Bank when the World Bank is a copy", async () => {
  const gap = (u: string) => {
    if (!isWb(u)) return imf(u, { "2024": 3, "2025": 2.5 }) ?? json({}, 404);
    const body = [{ page: 1 }, decodeURIComponent(u.split("/indicator/")[1].split("?")[0]).split(";").map((id) => ({ indicator: { id, value: id }, country: { id: "BB", value: "Barbados" }, countryiso3code: "BRB", date: "2025", value: id === "NY.GDP.MKTP.KD.ZG" ? null : 2 }))];
    return json(body);
  };
  const c = await seeded("/v1/snapshot/BRB", gap);
  const live = await call("/v1/snapshot/BRB", c);
  assert.ok(live.body.notes.some((n: string) => n.startsWith("The World Bank publishes no figure here")));
  upstream((u) => (isWb(u) ? down() : gap(u)));
  const r = await call("/v1/snapshot/BRB", c);
  assert.ok(r.body.notes.some((n: string) => n.startsWith("StatCite's stored copy of the World Bank holds no figure here")), JSON.stringify(r.body.notes));
  assert.ok(!r.body.notes.some((n: string) => n.startsWith("The World Bank publishes no figure")));
});

test("the previous edition is an extra: never read from a copy, and not looked up for a claim judged on one", async () => {
  const path = "/v1/verify?indicator=govt_debt_gdp&country=BRB&period=2023&value=50";
  const answer = (u: string) => imf(u, { "2022": 110, "2023": 100, "2024": 98 }) ?? (isDbn(u) ? dbn(u) : json({}, 404));
  const c = fakeCache();
  upstream(answer);
  const live = await call(path, c);
  assert.equal(live.body.revision_check.status, "checked", JSON.stringify(live.body.revision_check));
  assert.match(live.cc, /max-age=[1-9]/);
  assert.equal(c.count.put, 0);
  upstream((u) => (isDbn(u) ? down() : answer(u)));
  const r = await call(path, c);
  assert.equal(r.body.verdict, "mismatch");
  assert.equal(r.body.revision_check.status, "unavailable");
  assert.equal(c.count.match, 0);
  assert.match(r.cc, /no-store/);

  const growth = "/v1/verify?indicator=gdp_growth&country=BRB&period=2024&value=50";
  const c2 = await seeded(growth);
  upstream((u) => (isWb(u) ? down() : healthy(u)));
  const s = await call(growth, c2);
  assert.equal(s.body.stored_copy, true);
  assert.match(s.body.revision_check.note, /official figure here is a stored copy/);
  assert.ok(hits.every(isWb), hits.join());
});

test("a comparison never reads a copy's last year as the source's last year", async () => {
  const c = await seeded("/v1/compare?indicator=gdp_growth&country=BRB&period=2025", (u) => (isWb(u) ? wb(u) : imf(u, { "2024": 3, "2026": 2 }) ?? json({}, 404)));
  const answer = (u: string) => (isWb(u) ? down() : imf(u, { "2024": 3, "2025": 2.4, "2026": 2 }) ?? json({}, 404));
  // One year past the end of the copy, so its neighbours are in the window.
  upstream(answer);
  const past = await call("/v1/compare?indicator=gdp_growth&country=BRB&period=2026", c);
  const row = past.body.results.find((x: any) => /World Bank/.test(x.source));
  assert.equal(row.ok, false, JSON.stringify(row));
  assert.match(JSON.stringify(row), /did not answer/);
  // With no period named, the notes speak of the copy.
  upstream(answer);
  const latest = await call("/v1/compare?indicator=gdp_growth&country=BRB", c);
  assert.ok(latest.body.results.some((x: any) => x.stored_copy));
  assert.doesNotMatch(latest.body.notes.join(" "), /every responding source publishes|World Bank[^.]*publishes to|not a truncated lookup/);
  // The copy runs later than the other source, which is when the note names it.
  const shorter = (u: string) => imf(u, { "2023": 4, "2024": 3 }) ?? json({}, 404);
  upstream((u) => (isWb(u) ? down() : shorter(u)));
  const copied = (await call("/v1/compare?indicator=gdp_growth&country=BRB", c)).body.notes.join(" ");
  assert.match(copied, /every answer and stored copy here holds\. StatCite's copy of World Bank[^.]* runs to 2025/);
  upstream((u) => (isWb(u) ? wb(u) : shorter(u)));
  const live = (await call("/v1/compare?indicator=gdp_growth&country=BRB", c)).body.notes.join(" ");
  assert.match(live, /every responding source publishes\. World Bank[^.]* publishes to 2025/, "control");
});

test("the freshness warning on a copy does not say the source is answering", async () => {
  const path = "/v1/indicator/euro_area_hicp?country=EMU";
  const c = await seeded(path, () => sdmx());
  c.age(6 * DAY);
  const at = (now: number, live: boolean) => {
    upstream(live ? () => sdmx() : down);
    return getIndicator({ now: () => new Date(now), baseUrl: "https://statcite.test", copies: c.store() } as any, "euro_area_hicp", "EMU");
  };
  const later = Date.UTC(2028, 0, 1);
  const live = (await at(later, true)).notes.join(" ");
  assert.match(live, /returning data successfully/, "control: two years on, a live series is flagged");
  const copy = await at(later, false);
  assert.equal(copy.stored_copy, true);
  assert.doesNotMatch(copy.notes.join(" "), /freshness warning/, "the copy was current when it was read");
  // A copy that was already old when it was read is flagged in words that fit it.
  const old = sdmx();
  const oldBody = JSON.stringify(await old.json()).split("2026-1").join("2020-1");
  const c2 = await seeded(path, () => json(oldBody));
  upstream(down);
  const stale = (await call(path, c2)).body.notes.join(" ");
  assert.match(stale, /in the stored copy is 2020-12, about \d+ months old when the copy was read/);
  assert.doesNotMatch(stale, /returning data successfully/);
});

test("a live series without the year is still an answer about the source", async () => {
  upstream(healthy);
  const r = await call("/v1/verify?indicator=population&country=BRB&period=2019&value=2.5");
  assert.equal(r.body.verdict, "cannot_verify");
  assert.match(r.body.explanation, /No official observation for 2019/);
});

test("a caller that needs the answer does not share a flight with one that can do without", async () => {
  const hostState = new Map([["x.test", 3]]);
  upstream(() => json({ v: 1 }));
  const [extra, needed] = await Promise.allSettled([
    fetchJson("https://x.test/a", { hostState, skipSpent: true }),
    fetchJson("https://x.test/a", { hostState }),
  ]);
  assert.equal(extra.status, "rejected");
  assert.equal(needed.status, "fulfilled");
});

test("strict_source may serve a copy of the source it names, and never another source", async () => {
  const c = await seeded("/v1/indicator/gdp_growth?country=BRB");
  const answer = (u: string) => (isWb(u) ? down() : imf(u, { "2024": 3 }) ?? json({}, 404));
  upstream(answer);
  const held = await call("/v1/indicator/gdp_growth?country=BRB&strict_source=1", c);
  assert.equal(held.body.stored_copy, true);
  assert.equal(held.body.fallback_used, undefined);
  upstream(answer);
  assert.equal((await call("/v1/indicator/gdp_growth?country=BRB&strict_source=1", fakeCache())).status, 422);
});

test("MCP get_indicator and fetch disclose a copy too", async () => {
  const c = await seeded("/v1/indicator/gdp_growth?country=BRB");
  const readOn = day(Date.now() - 2 * DAY);
  for (const [name, args] of [["get_indicator", { indicator: "gdp_growth", country: "BRB" }], ["fetch", { id: "indicator/gdp_growth/BRB" }]] as const) {
    upstream(down);
    const r = await call("/mcp", c, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }) });
    const text = JSON.stringify(r.body);
    assert.ok(text.includes("The World Bank did not answer") && text.includes(readOn), `${name}: ${text.slice(0, 500)}`);
    assert.ok(!text.includes(`Retrieved ${day(Date.now())}`));
  }
});

test("fx_convert never touches the store", async () => {
  const c = fakeCache();
  upstream((u) => (u.includes("frankfurter") ? json({ EUR: "Euro", USD: "US Dollar" }) : healthy(u)));
  await call("/v1/fx?amount=1&from=JMD&to=USD&date=2024", c);
  assert.ok(hits.some(isWb), "control: the World Bank rail was used");
  assert.deepEqual(c.count, { match: 0, put: 0 });
});

// ——— what an outage may cost ———

const ISOS = ["USA", "GBR", "CAN", "AUS", "JPN", "CHE", "SWE", "NOR", "DNK", "NZL", "BRA", "MEX", "IND", "ZAF", "KOR"];
// The limit itself, in every combination of outages: test/subrequest-budget.test.ts.

test("the limits are the ones the changelog states", () => {
  assert.equal(COPY_MAX_AGE_MS, 604_800_000, "seven days");
  assert.equal(COPY_MAX_CHARS, 524_288);
  assert.deepEqual([COPY_MISSES_PER_REQUEST, COPY_SAVES_PER_REQUEST, COPY_REFRESHES_PER_REQUEST], [5, 5, 2]);
});

test("a copy is kept for seven days, and a long real series is not too big to keep", async () => {
  const path = "/v1/series?id=worldbank/SP.POP.TOTL&country=BRB";
  const c = await seeded(path, (u) => wb(u, Object.fromEntries(Array.from({ length: 1000 }, (_, i) => [String(1026 + i), i * 1234.5]))));
  const [entry] = c.entries.values();
  assert.ok(entry.body.length > 80_000, String(entry.body.length));
  assert.equal(entry.headers["cache-control"], "public, max-age=604800");
});

test("a source that is down is given up only when the calls it would take are needed", async () => {
  const ask = async (i: number, hostState: Map<string, number>, answer = down) => { upstream(answer); await fetchJson(`https://x.test/${i}`, { hostState }).catch(() => {}); return hits.length; };
  const alone = new Map<string, number>();
  let total = 0;
  for (let i = 0; i < 15; i++) total += await ask(i, alone);
  assert.equal(total, 31, "one full series, then two requests each");
  const batch = new Map<string, number>();
  claimsWaiting(batch, 22);
  assert.equal(await ask(0, batch), 3);
  assert.equal(await ask(1, batch), 2);
  claimsWaiting(batch, 24);
  assert.equal(await ask(2, batch), 0, "5 calls made and 48 kept for claims waiting");
  claimsWaiting(batch, 1);
  assert.equal(await ask(3, batch, () => json({ ok: 1 })), 1, "and it is asked again once there is room");
});

test("a source that is back within a second costs a batch nothing", async () => {
  // In time, with the real pauses. Counting failed requests cannot show this.
  _setRetryDelayScale(1);
  try {
    for (const [indicator, period, claimed_value] of [["policy_rate", "2026-12", 4], ["worldbank/SP.POP.TOTL", "2024", 3.5], ["gdp_growth", "2024", 3.5]] as const) {
      const t0 = Date.now();
      upstream(async (u) => { await new Promise((r) => setTimeout(r, 60)); return Date.now() - t0 < 700 ? down() : healthy(u); });
      const r = await call("/v1/verify_claims", fakeCache(), claimsOf(ISOS.map((country) => ({ indicator, country, period, claimed_value }))));
      assert.equal(r.body.summary.match, 15, `${indicator}: ${JSON.stringify(r.body.summary)}`);
    }
  } finally {
    _setRetryDelayScale(0);
  }
});

test("one request's dead host does not answer for another request", async () => {
  const c = fakeCache();
  const { match } = c.cache;
  c.cache.match = async (key) => { await new Promise((r) => setTimeout(r, 30)); return match(key); };
  const spent = new Map([["x.test", 3]]);
  claimsWaiting(spent, 30);
  upstream(() => json({ v: "live" }));
  const [a, b] = await Promise.allSettled([
    fetchJson("https://x.test/a", { hostState: spent, copies: { store: c.store(), holds: () => true } }),
    fetchJson("https://x.test/a", { hostState: new Map(), copies: { store: c.store(), holds: () => true } }),
  ]);
  assert.equal(a.status, "rejected");
  assert.equal(b.status, "fulfilled");
});

test("a request with a fresh source keeps its full schedule beside one that has given up", async () => {
  upstream((_u, n) => (n <= 4 ? down() : json({ v: "live" })));
  const [a, b] = await Promise.allSettled([new Map([["x.test", 3]]), new Map<string, number>()].map((hostState) => fetchJson("https://x.test/a", { hostState })));
  assert.equal(a.status, "rejected");
  assert.deepEqual(b.status === "fulfilled" && b.value, { v: "live" }, "its third attempt was the one that worked");
});

test("a year asked of a monthly copy is told to name a month", async () => {
  const c = await seeded("/v1/indicator/policy_rate?country=USA");
  upstream(down);
  const r = await call("/v1/verify?indicator=policy_rate&country=USA&period=2026&value=4", c);
  assert.equal(r.body.verdict, "cannot_verify");
  assert.equal(r.body.stored_copy, true);
  assert.match(r.body.explanation, /specify the period as YYYY-MM/);
});

test("a one-digit month is that month, never October", async () => {
  const labels = ["2026-01", "2026-02", "2026-10", "2026-11"];
  const answer = () => json({ data: { dataSets: [{ series: { "0:0": { observations: { "0": ["5"], "1": ["5.1"], "2": ["5.9"], "3": ["6"] } } } }], structure: { name: "Rates", dimensions: { observation: [{ values: labels.map((id) => ({ id })) }] } } } });
  const c = await seeded("/v1/indicator/policy_rate?country=USA", answer);
  for (const live of [true, false]) {
    upstream(live ? answer : down);
    const r = await call("/v1/verify?indicator=policy_rate&country=USA&period=2026-1&value=5", live ? undefined : c);
    assert.equal(r.body.verdict, "match", JSON.stringify(r.body).slice(0, 200));
    assert.equal(r.body.period, "2026-01");
    // No such month, so nothing may stand in for it.
    const none = await call("/v1/verify?indicator=policy_rate&country=USA&period=2026-0&value=5", live ? undefined : c);
    assert.notEqual(none.body.verdict, "match");
  }
});

test("a year asked of a quarterly series is told to name a quarter", async () => {
  const answer = () => json({ provider: { name: "X" }, dataset: { code: "Q", name: "Q" }, series: { docs: [{ "@frequency": "quarterly", dataset_code: "Q", dataset_name: "Q", provider_code: "X", series_code: "A.B", series_name: "A.B", period: ["2026-Q1", "2026-Q2"], value: [1, 2] }] } });
  const c = await seeded("/v1/series?id=dbnomics/X/Q/A.B", answer);
  for (const live of [true, false]) {
    upstream(live ? answer : down);
    const r = await call("/v1/verify?indicator=dbnomics/X/Q/A.B&period=2026&value=2", live ? undefined : c);
    assert.match(r.body.explanation, /specify the period as YYYY-Qn\./);
  }
});

test("a claim's error reads as sentences", async () => {
  upstream(down);
  const r = await call("/v1/verify_claims", undefined, claimsOf([{ indicator: "worldbank/SP.POP.TOTL", country: "USA", period: "2024", claimed_value: 1 }]));
  assert.match(r.body.results[0].error, /HTTP 503[^.]*\. Usually transient/);
});

test("a request that ran short does not answer for another that did not", async () => {
  // Out of calls after one try, and out of cache lookups.
  const short = new Map<string, number>();
  claimsWaiting(short, 25);
  upstream((_u, n) => (n === 1 ? down() : json({ v: "live" })));
  const [a, b, own] = await Promise.allSettled([short, new Map<string, number>(), short].map((hostState) => fetchJson("https://x.test/a", { hostState })));
  assert.deepEqual([a.status, b.status, own.status], ["rejected", "fulfilled", "rejected"]);
  assert.equal(hits.length, 2, "one for each request");

  const c = await withCopy();
  const spentStore = c.store();
  for (let i = 0; i < COPY_MISSES_PER_REQUEST; i++) await spentStore.read(`https://none.test/${i}`);
  upstream(down);
  const [d, e] = await Promise.allSettled([spentStore, c.store()].map((store) => fetchJson(X, { hostState: new Map(), copies: { store, holds } })));
  assert.equal(d.status, "rejected");
  assert.deepEqual(e.status === "fulfilled" && e.value, { v: "old" });
});

test("a comparison left with one copy does not say a source responded", async () => {
  const c = await seeded("/v1/indicator/gdp_growth?country=BRB");
  upstream(down);
  const notes = (await call("/v1/compare?indicator=gdp_growth&country=BRB", c)).body.notes.join(" ");
  assert.match(notes, /The only figure here is a stored copy/);
  assert.doesNotMatch(notes, /Only one source responded/);
});

test("a live batch that also probes every previous edition stays inside 50", async () => {
  const c = fakeCache();
  upstream((u) => (isWb(u) ? wb(u) : isDbn(u) ? dbn(u) : json({}, 404)));
  const r = await call("/v1/verify_claims", c, claimsOf(ISOS.map((country) => ({ indicator: "gdp_growth", country, period: "2024", claimed_value: 90 }))));
  assert.equal(r.body.summary.mismatch, 15);
  assert.ok(r.body.results.every((x: any) => x.verification.revision_check.status === "checked"));
  assert.equal(c.count.put, COPY_SAVES_PER_REQUEST);
  assert.ok(hits.length + c.count.put + c.count.match <= 50, `${hits.length} + ${c.count.put}`);
});

test("a blip that hits the first four requests costs a batch nothing", async () => {
  upstream((u, n) => (n <= 4 ? down() : wb(u)));
  const r = await call("/v1/verify_claims", undefined, claimsOf(ISOS.map((country) => ({ indicator: "population", country, period: "2024", claimed_value: 3.5 }))));
  assert.equal(r.body.summary.match, 15);
});

test("a caller with neither option still makes every attempt against a host that is already failing", async () => {
  const hostState = new Map([["x.test", 2]]);
  upstream((_u, n) => (n === 1 ? down() : json({ ok: 1 })));
  assert.deepEqual(await fetchJson("https://x.test/a", { hostState }), { ok: 1 });
});

test("two failures are enough to serve a copy, and one is not", async () => {
  const copies = async () => {
    const c = fakeCache();
    await c.keep("https://x.test/a", '{"from":"copy"}');
    return { store: c.store(), holds: () => true };
  };
  upstream((_u, n) => (n === 1 ? down() : json({ from: "live" })));
  assert.deepEqual(await fetchJson("https://x.test/a", { copies: await copies() }), { from: "live" });
  upstream(down);
  assert.deepEqual(await fetchJson("https://x.test/a", { copies: await copies() }), { from: "copy" });
  assert.equal(hits.length, 2);
  // A caller allowed only one attempt still gets the copy.
  // From a host that has already failed out, the copy comes first and nothing is asked.
  for (const [opts, asked] of [[{ retry: false }, 1], [{ hostState: new Map([["x.test", 3]]) }, 0]] as const) {
    upstream(down);
    assert.deepEqual(await fetchJson("https://x.test/a", { ...opts, copies: await copies() }), { from: "copy" });
    assert.equal(hits.length, asked);
  }
});

// ——— the slow source ———

const later = (ms: number, res: () => Response) => new Promise<Response>((r) => setTimeout(() => r(res()), ms));
const X = "https://slow.test/a";
async function withCopy(match?: (key: string) => Promise<Response | undefined>) {
  const c = fakeCache();
  await c.keep(X, '{"v":"old"}');
  if (match) c.cache.match = match;
  return c;
}
const holds = (d: any) => d?.v !== undefined;

test("a source that is only slow refreshes the copy after the response has gone", async () => {
  const c = await withCopy();
  upstream(() => later(90, () => json({ v: "new" })));
  const store = c.store();
  assert.deepEqual(await fetchJson(X, { timeoutMs: 30, copies: { store, holds } }), { v: "old" });
  assert.equal(hits.length, 1);
  store.flush();
  await c.settle();
  const [entry] = c.entries.values();
  assert.equal(entry.body, '{"v":"new"}');
  assert.ok(Date.now() - Date.parse(entry.headers["x-statcite-saved-at"]) < 5000);
  assert.deepEqual(await fetchJson(X), { v: "new" }, "and the next reader in this isolate has it");
});

test("an answer that lands while the copy is being looked up is the one used", async () => {
  const c = await withCopy();
  const { match } = c.cache;
  c.cache.match = async (key) => { await new Promise((r) => setTimeout(r, 90)); return match(key); };
  upstream(() => later(60, () => json({ v: "new" })));
  assert.deepEqual(await fetchJson(X, { timeoutMs: 30, copies: { store: c.store(), holds } }), { v: "new" });
});

test("a refusal that lands while the copy is being looked up is the source's answer", async () => {
  const c = await withCopy();
  const { match } = c.cache;
  c.cache.match = async (key) => { await new Promise((r) => setTimeout(r, 90)); return match(key); };
  upstream(() => later(60, () => json({ message: "gone" }, 404)));
  await assert.rejects(fetchJson(X, { timeoutMs: 30, copies: { store: c.store(), holds } }), /404/);
});

test("a 503 that lands while the copy is being looked up does not cost the copy", async () => {
  const c = await withCopy();
  const { match } = c.cache;
  c.cache.match = async (key) => { await new Promise((r) => setTimeout(r, 90)); return match(key); };
  upstream(() => later(60, down));
  assert.deepEqual(await fetchJson(X, { timeoutMs: 30, copies: { store: c.store(), holds } }), { v: "old" });
});

for (const [name, stuck] of [["never replies", () => new Promise<Response>(() => {})], ["stalls part way", async () => new Response(new ReadableStream(), { headers: { "x-statcite-saved-at": new Date().toISOString() } })]] as const) test(`a cache that ${name} does not hold up the answer`, async () => {
  const c = await withCopy(stuck);
  upstream(down);
  const t0 = Date.now();
  await assert.rejects(fetchJson(X, { copies: { store: c.store(), holds } }), /503/);
  assert.ok(Date.now() - t0 < 4000);
});

test("at most two slow requests are left running behind copies", async () => {
  const c = fakeCache();
  const urls = Array.from({ length: 6 }, (_, i) => `https://slow.test/${i}`);
  for (const u of urls) await c.keep(u, '{"v":"old"}');
  const signals: AbortSignal[] = [];
  _clearMemCache();
  globalThis.fetch = ((_u: unknown, init: RequestInit) => { signals.push(init.signal!); return new Promise<Response>(() => {}); }) as unknown as typeof fetch;
  const store = c.store();
  for (const u of urls) assert.deepEqual(await fetchJson(u, { timeoutMs: 20, copies: { store, holds } }), { v: "old" });
  assert.equal(signals.filter((s) => !s.aborted).length, 2);
});

test("a wait is never cut short by quick failures, and a third request is sent", async () => {
  const hang = () => new Promise<Response>(() => {});
  const good = () => json({ v: "new" });
  const reset = () => Promise.reject(new TypeError("reset"));
  const plans: Array<Array<() => Response | Promise<Response>>> = [
    [hang, down, good], [hang, () => json({}, 429), good], [hang, reset, good], [hang, hang, good],
    [() => later(60, down), down, good], [() => later(60, down), hang, good],
  ];
  for (const [i, plan] of plans.entries()) {
    upstream((_u, n) => plan[n - 1]());
    assert.deepEqual(await fetchJson(X, { timeoutMs: 30, patienceMs: 2000 }), { v: "new" }, `plan ${i}`);
    assert.equal(hits.length, 3);
  }
  // A quick failure is followed up after a pause, not after another whole timeout.
  upstream((_u, n) => [hang, down, good][n - 1]());
  const t0 = Date.now();
  await fetchJson(X, { timeoutMs: 700, patienceMs: 5000 });
  assert.ok(Date.now() - t0 < 1200, `${Date.now() - t0} ms`);
  // The source's own refusal ends the wait at once.
  upstream((_u, n) => (n === 1 ? hang() : json({ message: "no" }, 404)));
  await assert.rejects(fetchJson(X, { timeoutMs: 30, patienceMs: 5000 }), /404/);
  assert.equal(hits.length, 2);
});

test("a quick reply with no data in it does not beat the slow good one, and is used if nothing better comes", async () => {
  const none = () => ({ store: fakeCache().store(), holds });
  for (const quick of ["<html>maintenance</html>", '{"message":"try later"}']) {
    upstream((_u, n) => (n === 1 ? later(120, () => json({ v: "new" })) : json(quick)));
    assert.deepEqual(await fetchJson(X, { timeoutMs: 30, patienceMs: 2000, copies: none() }), { v: "new" });
  }
  upstream((_u, n) => (n === 1 ? new Promise<Response>(() => {}) : json('{"message":"no such series"}')));
  assert.deepEqual(await fetchJson(X, { timeoutMs: 30, patienceMs: 150, copies: none() }), { message: "no such series" });
});

test("a call never sends more than three requests, slow ones included", async () => {
  upstream((_u, n) => (n < 3 ? down() : later(80, () => json({ v: 1 }))));
  assert.deepEqual(await fetchJson(X, { timeoutMs: 30, patienceMs: 2000 }), { v: 1 });
  assert.equal(hits.length, 3);
});

test("the request that lost is stopped", async () => {
  const signals: AbortSignal[] = [];
  _clearMemCache();
  globalThis.fetch = (async (_u: unknown, init: RequestInit) => {
    signals.push(init.signal!);
    return signals.length === 1 ? new Promise<Response>(() => {}) : json({ v: 1 });
  }) as typeof fetch;
  await fetchJson(X, { timeoutMs: 30, patienceMs: 2000 });
  assert.equal(signals.length, 2);
  assert.ok(signals[0].aborted);
});

test("retry: false is never made to wait", async () => {
  upstream(() => new Promise<Response>(() => {}));
  const t0 = Date.now();
  await assert.rejects(fetchJson(X, { timeoutMs: 30, patienceMs: 5000, retry: false }));
  assert.ok(Date.now() - t0 < 1500);
  assert.equal(hits.length, 1);
});

test("a slow host is remembered: a wait that ran out spends it, and a slow answer does not clear it", async () => {
  const hostState = new Map<string, number>();
  upstream(() => new Promise<Response>(() => {}));
  await assert.rejects(fetchJson(X, { timeoutMs: 20, patienceMs: 80, hostState }));
  assert.equal(hostState.get("slow.test"), 3);
  hits = [];
  const t0 = Date.now();
  await assert.rejects(fetchJson("https://slow.test/b", { timeoutMs: 20, patienceMs: 5000, hostState }));
  assert.equal(hits.length, 1, "a later leg asks once");
  assert.ok(Date.now() - t0 < 1500, "and does not wait");

  const slow = new Map<string, number>();
  upstream(() => later(60, () => json({ v: 1 })));
  await fetchJson("https://slow.test/c", { timeoutMs: 20, patienceMs: 2000, hostState: slow });
  assert.equal(slow.get("slow.test"), 1);
});

test("callers with different patience do not share a flight", async () => {
  upstream(() => later(90, () => json({ v: 1 })));
  const [plain, patient] = await Promise.allSettled([fetchJson(X, { timeoutMs: 30, retry: false }), fetchJson(X, { timeoutMs: 30, patienceMs: 2000 })]);
  assert.equal(patient.status, "fulfilled");
  assert.ok(plain.status === "rejected" || hits.length > 2, "the impatient caller made its own request");
});

for (const [name, delay, firstFails, ask] of [
  ["a series", 24_000, false, () => fetchWbSeries("BRB", "SP.POP.TOTL").then((s) => s.observations.length)],
  ["a multi-series call", 24_000, false, () => fetchWbMulti("BRB", ["SP.POP.TOTL"]).then((m) => [...m.values()][0]!.observations.length)],
  ["nothing past 25 seconds", 40_000, false, () => fetchWbSeries("BRB", "SP.POP.TOTL")],
  ["nothing past 25 seconds, after a quick first failure", 40_000, true, () => fetchWbSeries("BRB", "SP.POP.TOTL")],
] as const) {
  test(`the World Bank adapter waits out a 24 second answer: ${name}`, async () => {
    _clearMemCache();
    mock.timers.enable({ apis: ["setTimeout", "Date"], now: Date.now() });
    const t0 = Date.now();
    try {
      let n = 0;
      // Unlike the other stubs, this one stops when it is told to, as fetch does.
      globalThis.fetch = ((url: string, init: RequestInit) => new Promise<Response>((ok, fail) => {
        if (firstFails && ++n === 1) return ok(down());
        setTimeout(() => ok(wb(url)), delay);
        init.signal!.addEventListener("abort", () => fail(new Error("aborted")));
      })) as unknown as typeof fetch;
      let done: unknown;
      const p = ask().then((s) => (done = s), (e) => (done = e));
      for (let t = 0; t < 60_000 && !done; t += 500) {
        mock.timers.tick(500);
        for (let k = 0; k < 5; k++) await new Promise((r) => setImmediate(r));
      }
      await p;
      const took = Date.now() - t0;
      if (delay < 25_000) assert.equal(done, 3, String(done));
      else assert.ok(done instanceof Error && took >= 24_500 && took <= 26_000, `${done} after ${took} ms`);
    } finally {
      mock.timers.reset();
    }
  });
}

test("the status probe asks the World Bank a question its cache has not seen", async () => {
  const probe = async (at: number) => {
    mock.timers.enable({ apis: ["Date"], now: at });
    try {
      upstream(healthy);
      await call("/v1/status");
      return hits.find(isWb);
    } finally {
      mock.timers.reset();
    }
  };
  const t = Date.UTC(2026, 11, 25);
  const [a, b] = [await probe(t), await probe(t + 121_000)];
  assert.ok(a && b && a !== b, `${a} then ${b}`);
});

// ——— the wiring ———

test("the deployed handler keeps copies in caches.default, through waitUntil", async () => {
  const c = fakeCache();
  const kept: Promise<unknown>[] = [];
  const g = globalThis as any;
  const had = "caches" in g ? g.caches : undefined;
  Object.defineProperty(g, "caches", { value: { default: c.cache }, configurable: true, writable: true });
  try {
    const exec = { waitUntil(this: unknown, p: Promise<unknown>) { assert.equal(this, exec, "waitUntil must keep its receiver"); kept.push(p); } };
    upstream(healthy);
    const req = () => new Request("https://statcite.test/v1/indicator/population?country=BRB");
    assert.equal((await worker.fetch(req(), env, exec)).status, 200);
    assert.equal(kept.length, 1);
    await Promise.all(kept);
    assert.equal(c.entries.size, 1);
    upstream(down);
    assert.equal(((await (await worker.fetch(req(), env, exec)).json()) as any).stored_copy, true);
  } finally {
    Object.defineProperty(g, "caches", { value: had, configurable: true, writable: true });
  }
});

test("a URL carrying a key is not looked up either", async () => {
  const c = fakeCache();
  assert.equal(await c.store().read("https://x.test/a?api_key=1"), undefined);
  assert.equal(c.count.match, 0);
});
