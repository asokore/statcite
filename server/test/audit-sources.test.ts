// Defects an audit on 26 December 2026 found in how a source's reply is chosen
// and read. In each one a caller was given a verdict or a statement about a
// source that the source's own reply did not support.

import { test } from "node:test";
import assert from "node:assert/strict";
import { handleRequest, type Env } from "../src/index.ts";
import { _clearMemCache } from "../src/core/upstream.ts";
import { cacheCopyStore, type CopyStore } from "../src/core/copies.ts";
import { compareSources, getIndicator, getIndicatorAsOf, getSeries } from "../src/core/series.ts";
import { dmMetadataBody, dmValuesBody, isDataMapperMetadataUrl, isDataMapperValuesUrl } from "./dm-fixtures.ts";

const env = { ASSETS: { fetch: async () => new Response("") }, BASE_URL: "https://statcite.test" } as unknown as Env;
const json = (body: unknown, status = 200) =>
  new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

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

async function rest(path: string, init?: RequestInit, copies?: CopyStore) {
  const res = await handleRequest(new Request(`https://statcite.test${path}`, init), env, copies);
  const body = (await res.json()) as any;
  return { status: res.status, body, err: body.error ?? {} };
}
const claims = (list: unknown[]): RequestInit => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ claims: list }) });
const at = (iso: string, surface?: "rest") => ({ now: () => new Date(iso), baseUrl: "https://statcite.test", ...(surface ? { surface } : {}) }) as any;
const enc = encodeURIComponent;

// --- ECB and BIS: the recent months are not the whole history (finding 2) ---

/** Every month from 1991-01 to `last`, cut to lastNObservations as the source does. */
function monthly(url: string, last = "2026-11") {
  const months: string[] = [];
  for (let y = 1991; y <= Number(last.slice(0, 4)); y++) for (let m = 1; m <= 12; m++) {
    const p = `${y}-${String(m).padStart(2, "0")}`;
    if (p <= last) months.push(p);
  }
  const n = Number(new URL(url).searchParams.get("lastNObservations") ?? 0);
  const kept = n ? months.slice(-n) : months;
  const value = (p: string) => (p === "2020-05" ? 0.1 : p === "2008-07" ? 4.1 : 2);
  const body = {
    dataSets: [{ series: { "0:0": { observations: Object.fromEntries(kept.map((p, i) => [i, [value(p)]])) } } }],
    structure: { name: "Rates", dimensions: { observation: [{ values: kept.map((id) => ({ id })) }] } },
  };
  return json(url.includes("bis.org") ? { data: body } : body);
}
const isFull = (u: string) => !u.includes("lastNObservations");

for (const [key, country, host] of [["euro_area_hicp", "EMU", "ecb.europa.eu"], ["policy_rate", "USA", "stats.bis.org"]] as const) {
  test(`${key}: a month older than the recent read is verified, not called unpublished`, async () => {
    upstream((u) => monthly(u));
    const old = await rest(`/v1/verify?indicator=${key}&country=${country}&period=2020-05&value=0.1`);
    assert.equal(old.body.verdict, "match", JSON.stringify(old.body));
    assert.ok(hits.every((u) => u.includes(host)));

    upstream((u) => monthly(u));
    const none = await rest(`/v1/verify?indicator=${key}&country=${country}&period=1985-05&value=0.1`);
    assert.equal(none.body.verdict, "cannot_verify");
    assert.match(none.body.explanation, /Available range: 1991-01/);
  });

  test(`${key}: an old window is answered in one read, and a recent one stays small`, async () => {
    upstream((u) => monthly(u));
    const old = await getIndicator(at("2026-12-26"), key, country, { start: "2008", end: "2008" });
    assert.equal(old.observations.find((o) => o.period === "2008-07")!.value, 4.1);
    assert.deepEqual(hits.map(isFull), [true]);

    for (const opts of [{ limit: 1 }, {}, { start: "2022" }, { start: "2023", end: "2024" }]) {
      upstream((u) => monthly(u));
      const r = await getIndicator(at("2026-12-26"), key, country, opts);
      assert.ok(r.observations.length > 0);
      assert.deepEqual(hits.map(isFull), [false], JSON.stringify(opts));
    }
  });
}

test("an SDMX window after the last month names that month, and no start it has not read", async () => {
  upstream((u) => monthly(u));
  await assert.rejects(getIndicator(at("2027-01-10"), "euro_area_hicp", "EMU", { start: "2027" }), (e: any) => {
    assert.deepEqual(e.details.available_range, { end: "2026-11" });
    return true;
  });
  assert.equal(hits.length, 1, "older months cannot hold a later year");
  // A year-over-year change for the first year held needs the year before it.
  upstream((u) => monthly(u));
  const yoy = await getIndicator(at("2026-12-26"), "euro_area_hicp", "EMU", { start: "2022", transform: "yoy" });
  assert.equal(yoy.observations[0].period, "2022-01");
});

test("in an outage a stored copy of the recent months still answers, and never denies an older one", async () => {
  const entries = new Map<string, Response>();
  const pending: Promise<unknown>[] = [];
  const cache = { match: async (k: string) => entries.get(k)?.clone(), put: async (k: string, r: Response) => void entries.set(k, r) };
  const store = () => cacheCopyStore(cache, (p) => void pending.push(p));
  const verify = async (period: string, value: number) => {
    const r = await rest(`/v1/verify?indicator=euro_area_hicp&country=EMU&period=${period}&value=${value}`, undefined, store());
    await Promise.all(pending.splice(0));
    return r;
  };
  upstream((u) => monthly(u));
  await verify("2026-11", 2);
  upstream(() => json({}, 503));
  const recent = await verify("2026-10", 2);
  assert.equal(recent.body.verdict, "match");
  assert.equal(recent.body.stored_copy, true);
  _clearMemCache();
  const old = await verify("2020-05", 0.1);
  assert.equal(old.status, 502, JSON.stringify(old.body));
  assert.equal(old.err.code, "upstream_unavailable");

  // Once the whole history has been read, its copy answers the old month too.
  upstream((u) => monthly(u));
  await verify("2020-05", 0.1);
  upstream(() => json({}, 503));
  const kept = await verify("2020-05", 0.1);
  assert.equal(kept.body.verdict, "match", JSON.stringify(kept.body));
  assert.equal(kept.body.stored_copy, true);
});

// --- as_of on the current edition, which no archive holds yet (finding 11) ---

const dmFor = (label: string, dataset: "WEO" | "FM" = "WEO") => (u: string) => {
  if (isDataMapperMetadataUrl(u)) {
    return json(dmMetadataBody(Object.fromEntries(["GGXWDG_NGDP", "NGDP_RPCH", "GGR_G01_GDP_PT"].map((c) => [c, { label: c, source: label, dataset }]))));
  }
  const code = u.split("/").pop()!;
  if (isDataMapperValuesUrl(u, code)) return json(dmValuesBody(code, { USA: { "2024": 122.3, "2025": 125, "2031": 140 }, DEU: { "2025": 0.2, "2027": 1.1, "2031": 0.7 } }));
  return json({ message: "not found" }, 404);
};

test("as_of on the edition the IMF serves live is judged on it, with a note", async () => {
  const ctx = at("2026-12-26");
  upstream(dmFor("World Economic Outlook (October 2026)"));
  const { result, edition, sourceInfo } = await getIndicatorAsOf(ctx, "govt_debt_gdp", "USA", new Date("2026-11-15"));
  assert.equal(edition, "2026-10");
  assert.equal(result.series_id, "imf/GGXWDG_NGDP");
  assert.equal(result.observations.find((o) => o.period === "2025")!.value, 125);
  assert.ok(result.notes.some((n) => /WEO 2026-10 is the IMF's current edition.*rounded to one decimal place/.test(n)), JSON.stringify(result.notes));
  assert.equal(sourceInfo.historical_source, "IMF WEO 2026-10 current edition (via the DataMapper API)");

  const v = await rest("/v1/verify?indicator=gdp_growth&country=DEU&period=2027&value=1.1&as_of=2026-12-20");
  assert.equal(v.body.verdict, "match", JSON.stringify(v.body));
  assert.equal(v.body.as_of.resolved_vintage, "2026-10");
  assert.equal(v.body.is_projection, true);
});

test("as_of never serves the live figure for an edition it is not", async () => {
  // A fresh request each time, because one request remembers the labels it has read.
  const asOf = (key: string, date: string, opts = {}) => getIndicatorAsOf(at("2026-12-26"), key, "USA", new Date(date), opts);
  upstream(dmFor("World Economic Outlook (April 2026)"));
  await assert.rejects(asOf("govt_debt_gdp", "2026-11-15"), /Could not retrieve the WEO:2026-10 vintage/);
  upstream(dmFor("World Economic Outlook (October 2026)"));
  assert.equal((await asOf("govt_debt_gdp", "2026-11-15")).result.series_id, "imf/GGXWDG_NGDP", "control: served without strict_source");
  await assert.rejects(asOf("govt_debt_gdp", "2012-06-01"), /WEO:2012-04 vintage/, "an old edition");
  await assert.rejects(asOf("govt_debt_gdp", "2026-11-15", { strictSource: true }), /WEO:2026-10 vintage/, "strict_source");
  // An edition the IMF has a dated flow for stays on the archives.
  upstream(dmFor("World Economic Outlook (April 2026)"));
  await assert.rejects(asOf("govt_debt_gdp", "2026-06-01"), /WEO:2026-04 vintage/);
  // The Fiscal Monitor is another database, and no live call is made for it.
  upstream(dmFor("Fiscal Monitor (October 2026)", "FM"));
  await assert.rejects(asOf("govt_revenue_gdp", "2026-11-15"), /WEO:2026-10 vintage/);
  assert.equal(hits.filter((u) => u.includes("datamapper")).length, 0);
});

// --- a country that contradicts the series id (findings 19 and 55) ---

const WEO_DIMS = ["weo-country", "weo-subject", "unit"];
function dbn(codes: string[], opts: { found?: number; provider?: string; dataset?: string; dims?: string[] } = {}) {
  const [provider, dataset] = [opts.provider ?? "IMF", opts.dataset ?? "WEO:2026-04"];
  return json({
    provider: { name: provider },
    dataset: { code: dataset, name: dataset, dimensions_codes_order: opts.dims ?? WEO_DIMS },
    series: {
      num_found: opts.found ?? codes.length,
      docs: codes.map((c) => ({ "@frequency": "annual", provider_code: provider, dataset_code: dataset, dataset_name: dataset, series_code: c, series_name: c, period: ["2022", "2023"], value: [2.5, 2.887] })),
    },
  });
}
const USA_ID = "dbnomics/IMF/WEO:latest/USA.NGDP_RPCH.pcent_change";

const CARIB = {
  provider: "ECCB",
  source: "Eastern Caribbean Central Bank",
  source_url: "https://www.eccb-centralbank.org/statistics/dashboards/central-government-debt",
  table_title: "Total Public Sector Debt",
  country: { iso3: "AIA", name: "Anguilla" },
  frequency: "annual",
  retrieved_at: "2026-12-02T02:00:00Z",
  periods: ["2023", "2024"],
  series: [{ label: "Domestic Debt", unit: "EC$M", observations: [{ period: "2023", value: 15 }, { period: "2024", value: 16 }] }, { label: "External Debt", unit: "EC$M", observations: [{ period: "2023", value: 160 }, { period: "2024", value: 170 }] }],
};
const CARIB_ID = "caribstat/ECCB/total-public-sector-debt/AIA.a";
const carib = (u: string) => (u.includes("_reviews") ? json({}, 404) : json(CARIB));

test("verify refuses a country that is not the one a WEO id names", async () => {
  upstream(() => dbn(["USA.NGDP_RPCH.pcent_change"]));
  const wrong = await rest(`/v1/verify?indicator=${enc(USA_ID)}&country=France&period=2023&value=2.9`);
  assert.equal(wrong.status, 422);
  assert.equal(wrong.err.code, "invalid_parameter");
  assert.match(wrong.err.message, /is a series for USA, and this request names France/);
  for (const country of ["", "&country=USA", "&country=United%20States"]) {
    const ok = await rest(`/v1/verify?indicator=${enc(USA_ID)}${country}&period=2023&value=2.9`);
    assert.equal(ok.body.verdict, "match", country);
  }
  const batch = await rest("/v1/verify_claims", claims([{ indicator: USA_ID, country: "Germany", period: "2023", claimed_value: 2.9 }]));
  assert.equal(batch.body.summary.match, 0);
  assert.equal(batch.body.results[0].code, "invalid_parameter");
});

test("the WEO's own code for Kosovo and for Palestine is not a conflict", async () => {
  for (const [code, country] of [["UVK", "Kosovo"], ["WBG", "PSE"]]) {
    upstream(() => dbn([`${code}.NGDP_RPCH.pcent_change`]));
    const r = await getSeries(at("2026-12-26"), `dbnomics/IMF/WEO:latest/${code}.NGDP_RPCH.pcent_change`, { country });
    assert.equal(r.observations.at(-1)!.value, 2.887, code);
  }
});

test("another DBnomics id is served with a note that the country was not applied", async () => {
  upstream(() => dbn(["A.CLV_PCH_PRE.B1GQ.DE"], { provider: "Eurostat", dataset: "nama_10_gdp", dims: ["freq", "unit", "na_item", "geo"] }));
  const id = "dbnomics/Eurostat/nama_10_gdp/A.CLV_PCH_PRE.B1GQ.DE";
  const r = await getSeries(at("2026-12-26"), id, { country: "Germany" });
  assert.ok(r.notes.some((n) => /country 'Germany' was not applied/.test(n)), JSON.stringify(r.notes));
  assert.ok(!(await getSeries(at("2026-12-26"), id)).notes.some((n) => /not applied/.test(n)));
});

test("a CaribStat id refuses another country, and answers for its own by code or name", async () => {
  upstream(carib);
  const wrong = await rest(`/v1/verify?indicator=${enc(CARIB_ID)}&country=Grenada&period=2023&value=15`);
  assert.equal(wrong.status, 422);
  assert.equal(wrong.err.code, "invalid_parameter");
  assert.match(wrong.err.message, /is a series for Anguilla, and this request names Grenada/);
  assert.equal((await rest(`/v1/series?id=${enc(CARIB_ID)}&country=Narnia`)).err.code, "unknown_country");
  for (const country of ["AIA", "Anguilla"]) {
    assert.equal((await rest(`/v1/verify?indicator=${enc(CARIB_ID)}&country=${country}&period=2023&value=15`)).body.verdict, "match");
  }
});

// --- a DBnomics id that cannot work, or names several series (25, 58, 29, 54) ---

test("a DBnomics 404 or 400 on an explicit id is an unknown series, and an outage stays one", async () => {
  for (const [status, http, code] of [[404, 422, "unknown_indicator"], [400, 422, "unknown_indicator"], [429, 502, "upstream_unavailable"], [503, 502, "upstream_unavailable"]] as const) {
    upstream(() => json({ message: "no" }, status));
    const r = await rest("/v1/series?id=dbnomics/IMF/WEO:latest/ZZZ.NGDP_RPCH.pcent_change");
    assert.equal(r.status, http, String(status));
    assert.equal(r.err.code, code, String(status));
    if (http === 422) assert.match(r.err.message, /No DBnomics series found for 'IMF\/WEO:latest\/ZZZ\.NGDP_RPCH\.pcent_change'.*case-sensitive/);
  }
  // In the registry chain a 404 still means that DBnomics publishes nothing.
  upstream((u) => (u.includes("worldbank") ? json([{ page: 0, pages: 0, per_page: 0, total: 0 }, null]) : u.includes("nomics") ? json({}, 404) : dmFor("World Economic Outlook (October 2026)")(u)));
  const absent = await rest("/v1/indicator/gdp_growth?country=AIA");
  assert.equal(absent.err.code, "no_published_data", JSON.stringify(absent.body));
});

test("a partial DBnomics id that matches several series is refused, naming what is missing", async () => {
  const codes = ["USA.BCA.us_dollars", "USA.BCA_NGDPD.pcent_gdp", "USA.GGR.national_currency", "USA.GGR_NGDP.pcent_gdp", "USA.PCPI.idx", "USA.LUR.pcent"];
  upstream(() => dbn(codes, { found: 44 }));
  const r = await rest("/v1/verify?indicator=dbnomics/IMF/WEO:latest/USA&period=2023&value=2.9");
  assert.equal(r.status, 422);
  assert.equal(r.err.code, "invalid_parameter");
  assert.match(r.err.message, /44 series match it/);
  assert.match(r.err.message, /leaves out: weo-subject, unit\./);
  assert.deepEqual(r.err.details.matches, codes.slice(0, 5));

  // A two-country mask leaves nothing out and still names two series.
  upstream(() => dbn(["FRA.NGDP_RPCH.pcent_change", "USA.NGDP_RPCH.pcent_change"]));
  const mask = await rest(`/v1/series?id=${enc("dbnomics/IMF/WEO:latest/USA+FRA.NGDP_RPCH.pcent_change")}`);
  assert.equal(mask.err.code, "invalid_parameter");
  assert.doesNotMatch(mask.err.message, /leaves out/);
  // The count is DBnomics's own, even when it sent back one series.
  upstream(() => dbn(["USA.PCPI.idx"], { found: 44 }));
  assert.equal((await rest("/v1/series?id=dbnomics/IMF/WEO:latest/USA")).status, 422);
});

test("a partial id that names one series, and an exact id among several, are served", async () => {
  upstream(() => dbn(["USA.NGDP_RPCH.pcent_change"]));
  assert.equal((await rest("/v1/series?id=dbnomics/IMF/WEO:latest/USA.NGDP_RPCH")).body.series_id, "dbnomics/IMF/WEO:2026-04/USA.NGDP_RPCH.pcent_change");
  upstream(() => dbn(["USA.NGDP_RPCH.pcent_change.x", "USA.NGDP_RPCH.pcent_change"]));
  assert.equal((await rest(`/v1/series?id=${USA_ID}`)).body.series_id, "dbnomics/IMF/WEO:2026-04/USA.NGDP_RPCH.pcent_change");
});

// --- a window the source only partly covers (finding 34) ---

type Rows = Record<string, number | null>;
const wbRows = (values: Rows) =>
  Object.entries(values).map(([date, value]) => ({ indicator: { id: "NY.GDP.MKTP.KD.ZG", value: "GDP growth" }, country: { id: "US", value: "United States" }, countryiso3code: "USA", date, value }));
const wbBody = (values: Rows) => [{ page: 1, pages: 1, per_page: 1000, total: Object.keys(values).length }, wbRows(values)];
const short = (notes: string[]) => notes.filter((n) => n.startsWith("You asked for years up to"));

test("a series that stops before the end year asked for says so once, and names the sources not asked", async () => {
  const wb = (u: string) => (u.includes("worldbank") ? json(wbBody({ "2025": null, "2024": 2.8, "2023": 2.9, "2022": 2.5 })) : json({}, 404));
  upstream(wb);
  const mcp = short((await getIndicator(at("2026-12-26"), "gdp_growth", "USA", { start: "2023", end: "2025", limit: 80 })).notes);
  assert.equal(mcp.length, 1);
  assert.match(mcp[0], /^You asked for years up to 2025\. The last value from this source is 2024\. 'gdp_growth' also lists IMF DataMapper API and IMF WEO \(via DBnomics\), not queried for this request\. Use compare_sources/);
  const onRest = short((await getIndicator(at("2026-12-26", "rest"), "gdp_growth", "USA", { start: "2023", end: "2025", limit: 80 })).notes);
  assert.match(onRest[0], /GET \/v1\/compare\?indicator=gdp_growth&country=USA&period=2025/);
  // Nothing to add where the window is covered, no end was named, or StatCite chose the window.
  for (const opts of [{ start: "2022", end: "2024" }, { start: "2023" }, { start: "2020", end: "2024" }, { end: "2025", limit: 1 }]) {
    assert.deepEqual(short((await getIndicator(at("2026-12-26"), "gdp_growth", "USA", opts)).notes), [], JSON.stringify(opts));
  }
  assert.ok(!(await compareSources(at("2026-12-26"), "gdp_growth", "USA", "2024")).notes.some((n) => /You asked for years/.test(n)));
});

test("a gap at the end of the window is not called the end of the source", async () => {
  upstream(() => json(wbBody({ "2024": 2.8, "2023": null, "2022": 2.5, "2021": 5.9 })));
  const r = await getSeries(at("2026-12-26"), "worldbank/NY.GDP.MKTP.KD.ZG", { country: "USA", start: "2021", end: "2023" });
  assert.deepEqual(short(r.notes), ["You asked for years up to 2023. The last value in that range is 2022."]);
});

// --- the default-row note over HTTP (finding 37) ---

test("the default-row note gives REST callers row=, and MCP callers the # form", async () => {
  upstream(carib);
  const id = `/v1/series?id=${CARIB_ID}`;
  const note = (await rest(id)).body.notes.find((n: string) => /No row was named/.test(n));
  assert.match(note, /Add &row=<label> to the request/);
  assert.doesNotMatch(note, /#Row Label/);
  assert.match((await rest(`${id}&row=External%20Debt`)).body.series_id, /#External Debt$/, "following the note gives another row");
  const mcp = (await getSeries(at("2026-12-26"), CARIB_ID)).notes.find((n) => /No row was named/.test(n))!;
  assert.match(mcp, /Add '#Row Label' to the series id to choose one\.$/);
});

// --- an empty or short World Bank reply (finding 56) ---

const HEAD = { page: 1, pages: 1, per_page: "1000", total: 66 };
const FAULTS: Array<[string, unknown]> = [
  ["an empty list", []],
  ["a header alone", [HEAD]],
  ["null rows", [HEAD, null]],
  ["no rows", [HEAD, []]],
  ["2 of 66 rows", [HEAD, wbRows({ "2016": 1.3, "2015": 0.1 })]],
  ["an outage notice", [{ message: [{ id: "105", key: "Service currently unavailable", value: "Try later" }] }]],
];

test("a World Bank reply that is empty or cut short is an outage, is asked again, and is not kept", async () => {
  const good = () => json(wbBody({ "2024": 2.95, "2023": 4.1 }));
  for (const [name, body] of FAULTS) {
    for (const path of ["/v1/verify?indicator=worldbank/FP.CPI.TOTL.ZG&country=USA&period=2023&value=4.1", "/v1/inflation?amount=1&from_year=2023&to_year=2024&country=USA"]) {
      upstream(() => json(body));
      const bad = await rest(path);
      assert.equal(bad.status, 502, `${name}: ${JSON.stringify(bad.body)}`);
      assert.equal(bad.err.code, "upstream_unavailable", name);
      assert.equal(hits.length, 3, `${name} is retried`);
      upstream(good, true);
      assert.equal((await rest(path)).status, 200, `${name} is not kept`);
    }
  }
  // The registry chain says a source is out, and never that nothing is published.
  upstream((u) => (u.includes("worldbank") ? json([]) : json({}, 404)));
  assert.equal((await rest("/v1/indicator/inflation_cpi?country=USA")).err.code, "upstream_unavailable");
  // The snapshot asks for many series at once, through the other call.
  upstream((u) => (u.includes("worldbank") ? json([HEAD, wbRows({ "2024": 2.8 })]) : json({}, 404)));
  assert.equal((await rest("/v1/snapshot/USA")).err.code ?? "none", "upstream_unavailable");
});

test("the World Bank's real 'no data' reply is still a coverage fact, asked once", async () => {
  for (const rows of [null, []]) {
    upstream((u) => (u.includes("worldbank") ? json([{ page: 0, pages: 0, per_page: 0, total: 0, sourceid: null, lastupdated: null }, rows]) : json({}, 404)));
    const r = await rest("/v1/indicator/life_expectancy?country=TWN");
    assert.equal(r.err.code, "no_published_data", JSON.stringify(r.body));
    assert.equal(hits.length, 1);
  }
});
