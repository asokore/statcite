// The review of 26 December 2026, read over the audit fixes before their release.
// Two rules run through it. An outage is never cached and never called missing
// data, nor the reverse. A list that was cut says so.

import { test } from "node:test";
import assert from "node:assert/strict";
import { handleRequest, type Env } from "../src/index.ts";
import { _clearMemCache } from "../src/core/upstream.ts";
import { cacheCopyStore, type CopyStore } from "../src/core/copies.ts";
import { compareSources, getIndicator, getIndicatorAsOf, getSeries } from "../src/core/series.ts";
import { verifyStat } from "../src/core/verify.ts";
import type { Ctx } from "../src/core/types.ts";
import { dmMetadataBody, dmValuesBody, isDataMapperMetadataUrl } from "./dm-fixtures.ts";

const env = { ASSETS: { fetch: async () => new Response("") }, BASE_URL: "https://statcite.test" } as unknown as Env;
const at = (iso: string, surface?: "rest"): Ctx => ({ now: () => new Date(iso), baseUrl: "https://statcite.test", ...(surface ? { surface } : {}) });
const NOW = "2026-12-26T12:00:00Z";
const json = (body: unknown, status = 200) => new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

let hits: string[] = [];
function upstream(answer: (url: string) => Response, keepCache = false) {
  if (!keepCache) _clearMemCache();
  hits = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    hits.push(url);
    return answer(url);
  }) as typeof fetch;
}
async function rest(path: string, copies?: CopyStore) {
  const res = await handleRequest(new Request(`https://statcite.test${path}`), env, copies);
  const body = (await res.json()) as any;
  return { status: res.status, cache: res.headers.get("cache-control"), body, err: body.error ?? {} };
}
async function mcp(name: string, args: unknown) {
  const res = await handleRequest(
    new Request("https://statcite.test/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
    }),
    env,
  );
  return JSON.parse(((await res.json()) as any).result.content[0].text);
}

type Rows = Record<string, number | null>;
const WB_NONE = [{ page: 0, pages: 0, per_page: 0, total: 0 }, null];
const wb = (rows: Rows, iso = "USA") => [
  { page: 1, pages: 1, per_page: 1000, total: Object.keys(rows).length },
  Object.entries(rows).map(([date, value]) => ({ indicator: { id: "X", value: "X" }, country: { id: iso, value: iso }, countryiso3code: iso, date, value })),
];
const LABEL = "World Economic Outlook (October 2026)";
const dmMeta = () => json(dmMetadataBody(Object.fromEntries(["NGDP_RPCH", "PCPIPCH", "BCA_NGDPD"].map((c) => [c, { label: c, source: LABEL, dataset: "WEO" as const }]))));
const dm = (rows: Record<string, Record<string, number>>) => (u: string) =>
  isDataMapperMetadataUrl(u) ? dmMeta() : json(dmValuesBody(u.split("/v1/")[1], rows));

/** Every month from `first` to `last`, cut to lastNObservations as the source does. */
function monthly(url: string, last = "2026-11", first = 1991, nulls: string[] = []) {
  const months: string[] = [];
  for (let y = first; y <= Number(last.slice(0, 4)); y++) for (let m = 1; m <= 12; m++) {
    const p = `${y}-${String(m).padStart(2, "0")}`;
    if (p <= last) months.push(p);
  }
  const n = Number(new URL(url).searchParams.get("lastNObservations") ?? 0);
  const kept = n ? months.slice(-n) : months;
  const body = {
    dataSets: [{ series: { "0:0": { observations: Object.fromEntries(kept.map((p, i) => [i, [nulls.includes(p) ? null : 2]])) } } }],
    structure: { name: "Rates", dimensions: { observation: [{ values: kept.map((id) => ({ id })) }] } },
  };
  return json(url.includes("bis.org") ? { data: body } : body);
}
const isFull = (u: string) => !u.includes("lastNObservations");
const cut = (notes: string[]) => notes.filter((n) => n.startsWith("Only the last "));

// --- an outage behind a "cannot verify" ---

test("a missing year is not cached while the IMF, which may have it, is down", async () => {
  const path = "/v1/verify?indicator=gdp_growth&country=USA&period=2027&claimed_value=2";
  upstream((u) => (u.includes("worldbank") ? json(wb({ "2023": 2.9 })) : json({}, 503)));
  const down = await rest(path);
  assert.equal(down.body.verdict, "cannot_verify");
  assert.match(down.body.explanation, /did not answer this request, so it may hold a figure/);
  assert.equal(down.body.source_unavailable, true);
  assert.equal(down.cache, "no-store");
  // The IMF answered and has nothing, so this one may be kept.
  upstream((u) => (u.includes("worldbank") ? json(wb({ "2023": 2.9 })) : u.includes("datamapper") ? dm({ USA: { "2023": 2.9, "2031": 2 } })(u) : json({}, 404)));
  const none = await rest(path);
  assert.match(none.body.explanation, /has none either/);
  assert.equal(none.body.source_unavailable, undefined);
  assert.match(none.cache!, /max-age=1800/);
});

// --- the sign hint ---

test("the sign hint needs the sizes to agree", async () => {
  const hints = async (official: number, claimed_value: number) => {
    upstream((u) => (u.includes("worldbank") ? json(wb({ "2020": official })) : json({}, 404)));
    return (await verifyStat(at(NOW), { indicator: "current_account_gdp", country: "USA", period: "2020", claimed_value })).diagnostics.join(" ");
  };
  for (const [o, c] of [[-0.6, 1], [-1.45, 1], [0.51, -1], [-0.05, 0.1]]) {
    assert.doesNotMatch(await hints(o, c), /opposite sign/, `${c} against ${o}`);
  }
  for (const [o, c] of [[-1.2314, 1.2], [-0.4874, 0.5], [-1.05, 1.1], [-3, 3], [2.9, -2.9]]) {
    assert.match(await hints(o, c), /opposite sign/, `${c} against ${o}`);
  }
});

// --- as_of on the edition the IMF serves live ---

test("as_of on the live edition never says the figure may differ from the published one", async () => {
  const live = dm({ USA: { "2020": 5.9, "2031": 1.8 } });
  upstream((u) => (u.includes("datamapper") ? live(u) : json({}, 404)));
  const r = await verifyStat(at(NOW), { indicator: "gdp_growth", country: "USA", period: "2020", claimed_value: 5.9, as_of: "2026-12" });
  assert.equal(r.verdict, "match");
  assert.equal(r.series.id, "imf/NGDP_RPCH");
  const text = r.notes.join(" ");
  assert.match(text, /This is the live series the IMF labels with that edition/);
  assert.doesNotMatch(text, /currently published figure|current published figure/);
  assert.equal(r.notes.filter((n) => /later editions may revise it/.test(n)).length, 1, JSON.stringify(r.notes));
  // An archived edition can differ from today's figure, and still says so twice.
  upstream(() => json({
    provider: { name: "IMF" }, dataset: { code: "WEO:2019-04", name: "WEO" },
    series: { num_found: 1, docs: [{ "@frequency": "annual", provider_code: "IMF", dataset_code: "WEO:2019-04", dataset_name: "WEO", series_code: "USA.NGDP_RPCH.pcent_change", series_name: "g", period: ["2018"], value: [2.9] }] },
  }));
  const old = await verifyStat(at(NOW), { indicator: "gdp_growth", country: "USA", period: "2018", claimed_value: 2.9, as_of: "2019-06" });
  assert.equal(old.notes.filter((n) => /currently published figure/.test(n)).length, 2, JSON.stringify(old.notes));
});

test("as_of on the current edition with the IMF down is an outage, not a bad date", async () => {
  const ask = (as_of: string, extra = {}) => verifyStat(at(NOW), { indicator: "gdp_growth", country: "USA", period: "2020", claimed_value: 5.9, as_of, ...extra });
  const imfDown = (u: string) => json({}, u.includes("datamapper") ? 503 : 404);
  upstream(imfDown);
  await assert.rejects(ask("2026-12"), (e: any) => {
    assert.equal(e.code, "upstream_unavailable");
    assert.match(e.message, /live series.*did not answer.*Retry shortly/);
    assert.doesNotMatch(e.message, /far outside that range|future date/);
    return true;
  });
  // The label is what proves the edition. Without it the figure cannot be used, and the date is still fine.
  upstream((u) => (isDataMapperMetadataUrl(u) ? json({}, 503) : u.includes("datamapper") ? json(dmValuesBody("NGDP_RPCH", { USA: { "2020": 5.9, "2031": 1.8 } })) : json({}, 404)));
  await assert.rejects(ask("2026-12"), (e: any) => e.code === "upstream_unavailable");
  // An old edition is not the live one, so the IMF being down changes nothing for it.
  upstream(imfDown);
  await assert.rejects(ask("2012-06"), (e: any) => e.code !== "upstream_unavailable" && /WEO:2012-04 vintage/.test(e.message));
  upstream(imfDown);
  await assert.rejects(ask("2026-12", { strict_source: true }), /WEO:2026-10 vintage/);
  assert.equal(hits.filter((u) => u.includes("datamapper")).length, 0, "strict_source asks no substitute");
});

// --- strict_source on an absence ---

const aiaInflation = {
  provider: "ECCB", source: "Eastern Caribbean Central Bank", source_url: "https://www.eccb-centralbank.org/", table_title: "Consumer Price Index",
  country: { iso3: "AIA", name: "Anguilla" }, frequency: "annual", retrieved_at: "2026-12-02T02:00:00Z", periods: ["2023"],
  series: [{ label: "Inflation Rate - end of period", unit: "%", observations: [{ period: "2023", value: 3.1 }] }],
};
const noWb = (u: string) => (u.includes("_reviews") ? json({}, 404) : u.includes("caribstat") ? json(aiaInflation) : u.includes("worldbank") ? json(WB_NONE) : json({}, 404));

test("strict_source on a series the primary does not publish is an absence, with the central bank pointer", async () => {
  upstream(noWb);
  const aia = await rest("/v1/indicator/inflation_cpi?country=AIA&strict_source=true");
  assert.equal(aia.status, 422);
  assert.equal(aia.err.code, "no_published_data", JSON.stringify(aia.body));
  assert.equal(aia.err.details.no_published_data, true);
  assert.equal(aia.err.details.related_series[0].id, "caribstat/ECCB/consumer-price-index/AIA.a#Inflation Rate - end of period");
  assert.match(aia.err.message, /World Bank WDI.*strict_source=true.*IMF DataMapper API/);
  assert.doesNotMatch(aia.err.message, /\.\.|None of the sources/);
  assert.ok(hits.every((u) => !u.includes("imf.org")), "the IMF was not asked");

  upstream(noWb);
  const v = await rest("/v1/verify?indicator=inflation_cpi&country=AIA&period=2023&value=3&strict_source=true");
  assert.equal(v.status, 200, JSON.stringify(v.body));
  assert.equal(v.body.verdict, "cannot_verify");
  assert.ok(v.body.diagnostics.some((d: string) => /3\.1/.test(d)));
  // Only one source was asked, so nothing may be said about the others.
  assert.doesNotMatch(JSON.stringify(v.body), /No source StatCite uses|by any source StatCite serves/);

  upstream(noWb);
  const twn = await rest("/v1/indicator/inflation_cpi?country=TWN&strict_source=true");
  assert.equal(twn.err.code, "no_published_data");
  assert.equal(twn.err.details.related_series, undefined);
});

test("strict_source on a window the primary does not reach is out of range, and an outage stays one", async () => {
  upstream((u) => (u.includes("worldbank") ? json(wb({ "2022": 2.5, "2023": 2.9 })) : json({}, 404)));
  const late = await rest("/v1/indicator/gdp_growth?country=USA&start_year=2027&strict_source=true");
  assert.equal(late.err.code, "out_of_range", JSON.stringify(late.body));
  assert.deepEqual(late.err.details.available_range, { start: "2022", end: "2023" });
  assert.doesNotMatch(late.err.message, /\.\./);
  upstream(() => json({}, 503));
  const down = await rest("/v1/indicator/gdp_growth?country=GRD&strict_source=true");
  assert.equal(down.err.code, "primary_source_unavailable");
  assert.notEqual(down.err.details.no_published_data, true);
});

// --- a list that was cut ---

test("a window longer than the row limit says what was held back and how to get it", async () => {
  upstream((u) => monthly(u));
  const r = await rest("/v1/indicator/euro_area_hicp?country=EMU&start_year=2000&end_year=2010");
  assert.equal(r.body.observations.length, 80);
  assert.deepEqual(cut(r.body.notes), ["Only the last 80 of 132 periods are shown, from 2004-05. The first one held back is 2000-01. Ask again with end_year=2004 to read the earlier ones."]);
  // Following the note reaches every month.
  const rest1 = await rest("/v1/indicator/euro_area_hicp?country=EMU&start_year=2000&end_year=2004");
  assert.equal(rest1.body.observations[0].period, "2000-01");
  assert.deepEqual(cut(rest1.body.notes), []);
  assert.deepEqual(cut((await mcp("get_indicator", { indicator: "euro_area_hicp", country: "EMU", start_year: 2000, end_year: 2010 })).notes), cut(r.body.notes), "MCP says the same");
  // A rebased series loses its base month, so the note names it.
  const index = await rest("/v1/indicator/euro_area_hicp?country=EMU&start_year=2015&transform=index");
  assert.match(cut(index.body.notes)[0], /The first one held back is 2015-01\./);
  // Nothing cut, or one value asked for: nothing to say.
  for (const q of ["start_year=2023&end_year=2024", "start_year=2022", "latest_only=true"]) {
    assert.deepEqual(cut((await rest(`/v1/indicator/euro_area_hicp?country=EMU&${q}`)).body.notes), [], q);
  }
});

test("/v1/series, get_series and fetch say it too", async () => {
  const daily = (year: number) => Array.from({ length: 200 }, (_, i) => new Date(Date.UTC(year, 0, 1 + i)).toISOString().slice(0, 10));
  const dbn = (periods: string[]) => json({
    provider: { name: "ECB" }, dataset: { code: "D", name: "D" },
    series: { num_found: 1, docs: [{ "@frequency": "daily", provider_code: "ECB", dataset_code: "D", dataset_name: "D", series_code: "S", series_name: "S", period: periods, value: periods.map(() => 1) }] },
  });
  const months = Array.from({ length: 150 }, (_, i) => `${2010 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`);
  upstream(() => dbn(months));
  const want = "Only the last 120 of 150 periods are shown, from 2012-07. The first one held back is 2010-01. Ask again with end_year=2012 to read the earlier ones.";
  assert.deepEqual(cut((await rest("/v1/series?id=dbnomics/ECB/D/S")).body.notes), [want]);
  assert.deepEqual(cut((await mcp("get_series", { series_id: "dbnomics/ECB/D/S" })).notes), [want]);
  // Years cannot reach inside one year, so the note must not send a caller round in a circle.
  upstream(() => dbn(daily(2024)));
  const [stuck] = cut((await getSeries(at(NOW), "dbnomics/ECB/D/S", { limit: 120 })).notes);
  assert.match(stuck, /^Only the last 120 of 200 periods are shown, from 2024-03-21\. The first one held back is 2024-01-01\./);
  assert.doesNotMatch(stuck, /end_year/);
  assert.match(stuck, /citation\.api_url/);
  // fetch takes no years, so it names the tool that does.
  upstream((u) => (u.includes("worldbank") ? json(wb(Object.fromEntries(Array.from({ length: 40 }, (_, i) => [String(1985 + i), 2])))) : json({}, 404)));
  const doc = await mcp("fetch", { id: "indicator/gdp_growth/USA" });
  assert.match(doc.text, /NOTE: Only the last 15 of 40 periods are shown, from 2010\. The first one held back is 1985\. Ask get_indicator with end_year=2009 to read the earlier ones\./);
});

test("a read of the recent months alone says it is one, and a comparison is not told about rows it never shows", async () => {
  upstream((u) => monthly(u));
  const r = await getIndicator(at(NOW), "policy_rate", "USA", { limit: 80 });
  assert.equal(r.observations.length, 60);
  assert.deepEqual(cut(r.notes), ["Only the last 60 months were read, from 2021-12. Ask again with start_year to read any earlier ones."]);
  assert.equal(hits.length, 1, "and no second read is made to find out");
  // fetch shows fifteen of them, and cannot say how many there are.
  upstream((u) => monthly(u));
  assert.match((await mcp("fetch", { id: "indicator/policy_rate/USA" })).text, /NOTE: Only the last 15 periods are shown, from 2025-09\. The first one held back is 2021-12 or earlier\. Ask get_indicator with end_year=2025/);
  // A source that holds fewer has been read whole.
  upstream((u) => monthly(u, "2026-11", 2024));
  assert.deepEqual(cut((await getIndicator(at(NOW), "policy_rate", "USA", { limit: 80 })).notes), []);

  upstream((u) => monthly(u));
  assert.ok(!(await compareSources(at(NOW), "policy_rate", "USA")).notes.some((n) => /Only the last/.test(n)));
  const long = Object.fromEntries(Array.from({ length: 70 }, (_, i) => [String(1955 + i), 2]));
  upstream((u) => (u.includes("worldbank") ? json(wb(long)) : json({}, 404)));
  assert.ok(!(await compareSources(at(NOW), "gdp_growth", "USA")).notes.some((n) => /Only the last/.test(n)));
});

// --- the second read of a monthly source ---

test("a month or year after the last one read costs one call, and an outage of the long history does not matter", async () => {
  const recentOnly = (u: string) => (isFull(u) ? json({}, 503) : monthly(u));
  for (const [key, country] of [["policy_rate", "USA"], ["euro_area_hicp", "EMU"]]) {
    upstream(recentOnly);
    const v = await rest(`/v1/verify?indicator=${key}&country=${country}&period=2026-12&value=3`);
    assert.equal(v.status, 200, JSON.stringify(v.body));
    assert.equal(v.body.verdict, "cannot_verify");
    assert.equal(hits.length, 1);
    assert.match(v.body.explanation, /The latest value is for 2026-11\./);
    assert.doesNotMatch(v.body.explanation, /2021-12/, "the 60-month read says nothing about where the series starts");

    upstream(recentOnly);
    const i = await rest(`/v1/indicator/${key}?country=${country}&start_year=2027`);
    assert.equal(i.status, 422, JSON.stringify(i.body));
    assert.equal(i.err.code, "out_of_range");
    assert.deepEqual(i.err.details.available_range, { end: "2026-11" });
    assert.match(i.err.message, /Published data runs to 2026-11, adjust the year range\./);
    assert.equal(hits.length, 1);
  }
  upstream(recentOnly);
  await compareSources(at(NOW), "policy_rate", "USA", "2027");
  assert.equal(hits.length, 1);
  // A month inside the recent read that the source left empty is empty in the long history too.
  upstream((u) => monthly(u, "2026-11", 1991, ["2024-05"]));
  const gap = await rest("/v1/verify?indicator=policy_rate&country=USA&period=2024-05&value=3");
  assert.equal(gap.body.verdict, "cannot_verify");
  assert.equal(hits.length, 1);
  assert.doesNotMatch(gap.body.explanation, /2021-12/);
});

test("the long history is still read for an older month, and its failure is an outage", async () => {
  upstream((u) => monthly(u));
  const old = await rest("/v1/verify?indicator=policy_rate&country=USA&period=2008-07&value=2");
  assert.equal(old.body.verdict, "match");
  assert.deepEqual(hits.map(isFull), [false, true]);
  upstream((u) => (isFull(u) ? json({}, 503) : monthly(u)));
  const down = await rest("/v1/verify?indicator=policy_rate&country=USA&period=2008-07&value=2");
  assert.equal(down.status, 502);
  assert.equal(down.err.code, "upstream_unavailable");
  upstream((u) => monthly(u));
  const before = await rest("/v1/verify?indicator=policy_rate&country=USA&period=1985-05&value=2");
  assert.match(before.body.explanation, /Available range: 1991-01.2026-11\./, "the whole history does say where it starts");
});

test("a series the first read held whole, and a quarter of a monthly one, cost one call", async () => {
  const recentOnly = (start: number) => (u: string) => (isFull(u) ? json({}, 503) : monthly(u, "2026-11", start));
  upstream(recentOnly(2024));
  const short = await rest("/v1/verify?indicator=policy_rate&country=KWT&period=2008-07&value=2");
  assert.equal(short.status, 200, JSON.stringify(short.body));
  assert.equal(short.body.verdict, "cannot_verify");
  assert.equal(hits.length, 1);
  upstream(recentOnly(1991));
  const quarter = await rest("/v1/verify?indicator=policy_rate&country=USA&period=2019-Q1&value=2");
  assert.equal(quarter.status, 200, JSON.stringify(quarter.body));
  assert.equal(quarter.body.verdict, "cannot_verify");
  assert.equal(hits.length, 1);
});

test("a stored copy that stops short sends the claim to the long history, and never denies the month", async () => {
  const entries = new Map<string, Response>();
  const pending: Promise<unknown>[] = [];
  const store = () => cacheCopyStore({ match: async (k: string) => entries.get(k)?.clone(), put: async (k: string, r: Response) => void entries.set(k, r) }, (p) => void pending.push(p));
  const verify = async (period: string) => {
    const r = await rest(`/v1/verify?indicator=policy_rate&country=USA&period=${period}&value=2`, store());
    await Promise.all(pending.splice(0));
    return r;
  };
  upstream((u) => monthly(u, "2026-10"));
  await verify("2026-10");
  upstream((u) => (isFull(u) ? monthly(u, "2026-11") : json({}, 503)));
  const live = await verify("2026-11");
  assert.equal(live.body.verdict, "match", JSON.stringify(live.body));
  upstream(() => json({}, 503));
  const gone = await verify("2026-12");
  assert.equal(gone.status, 502, JSON.stringify(gone.body));
});

test("a year claimed on a monthly series is asked for a month, in one read, with no range", async () => {
  for (const year of ["2024", "2008"]) {
    upstream((u) => monthly(u));
    const v = await rest(`/v1/verify?indicator=policy_rate&country=USA&period=${year}&value=3`);
    assert.equal(v.body.verdict, "cannot_verify");
    assert.match(v.body.explanation, /This series is higher-frequency, specify the period as YYYY-MM\./);
    assert.doesNotMatch(v.body.explanation, /Available range|2021-12/, year);
    assert.equal(hits.length, 1, year);
  }
});

test("a direct as_of call still pins the archive's own wording", async () => {
  upstream((u) => (u.includes("datamapper") ? dm({ USA: { "2020": 5.9, "2031": 1.8 } })(u) : json({}, 404)));
  const { result } = await getIndicatorAsOf(at(NOW), "gdp_growth", "USA", new Date("2026-12-01"));
  assert.ok(result.notes.some((n) => /^Pinned to the WEO:2026-10 vintage/.test(n) && /may differ from earlier vintages\.$/.test(n)), JSON.stringify(result.notes));
});
