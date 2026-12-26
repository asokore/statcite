// verify_stat and verify_claims: the audit of 26 December 2026. Verdict bands at
// their edges, the hints beside a verdict, period labels, and the claimed year the
// World Bank has not reached yet but the IMF has.

import { test } from "node:test";
import assert from "node:assert/strict";
import { handleRequest, type Env } from "../src/index.ts";
import { _clearMemCache } from "../src/core/upstream.ts";
import { isPercentSeries, judge, normalizePeriod, scaleDiagnostics, verifyStat } from "../src/core/verify.ts";
import { getIndicator } from "../src/core/series.ts";
import { ToolError, type Ctx } from "../src/core/types.ts";
import { dmMetadataBody, dmValuesBody, isDataMapperMetadataUrl } from "./dm-fixtures.ts";

const ctx = (): Ctx => ({ baseUrl: "https://statcite.test", now: () => new Date("2026-12-26T12:00:00Z") });
const h = { "content-type": "application/json" };
const json = (body: unknown, status = 200) => new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers: h });

type Values = Record<string, number | null>;
interface World {
  /** World Bank code, then ISO3, then year. */
  wb?: Record<string, Record<string, Values>>;
  /** IMF DataMapper code, then ISO3, then year. */
  dm?: Record<string, Record<string, Record<string, number>>>;
  dmStatus?: number;
  /** The previous WEO edition, served by the IMF's dated flow for any economy. */
  prev?: Values;
  /** The IMF's dated flows and DBnomics do not answer. */
  prevDown?: boolean;
}
const META = dmMetadataBody(Object.fromEntries(["NGDP_RPCH", "PCPIPCH", "BCA_NGDPD", "GGXCNL_NGDP"].map((c) => [c, { label: c, source: "World Economic Outlook (October 2026)", dataset: "WEO" as const, lastModified: "2026-10-14 09:00:00" }])));

let calls: string[] = [];
function stub(w: World) {
  _clearMemCache();
  calls = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : (input as Request).url;
    calls.push(url);
    if (url.includes("api.worldbank.org")) {
      const [, iso, code] = /\/country\/([^/]+)\/indicator\/([^?]+)/.exec(url)!;
      const row = w.wb?.[code]?.[iso];
      if (!row) return json([{ page: 0, pages: 0, per_page: 0, total: 0 }, null]);
      return json([{ page: 1, pages: 1, total: Object.keys(row).length }, Object.entries(row).map(([date, value]) => ({ indicator: { id: code, value: code }, country: { id: iso, value: iso }, countryiso3code: iso, date, value }))]);
    }
    if (url.includes("imf.org/external/datamapper")) {
      if (w.dmStatus) return json("{}", w.dmStatus);
      if (isDataMapperMetadataUrl(url)) return json(META);
      const code = url.split("/v1/")[1];
      return json(dmValuesBody(code, w.dm?.[code] ?? {}));
    }
    if (url.includes("api.imf.org") && w.prev && !w.prevDown) {
      const periods = Object.keys(w.prev);
      return json({ data: {
        dataSets: [{ series: { "0:0:0": { observations: Object.fromEntries(periods.map((p, i) => [i, [w.prev![p]]])) } } }],
        structures: [{ dimensions: { observation: [{ values: periods.map((p) => ({ id: p, value: p })) }] } }],
      } });
    }
    return json({}, w.prevDown ? 503 : 404);
  }) as typeof fetch;
}
const hosts = (part: string) => calls.filter((u) => u.includes(part)).length;
const verdictOf = (c: number, o: number, percent = true, tol = {}) => judge(c, o, percent, tol).verdict;

// ——— an official zero (finding 7) ———

test("an official zero: the caller's tolerance is read, and the documented band applies", () => {
  assert.equal(verdictOf(-0.2, 0, true, { tolerance_abs: 0.5 }), "match", "inside the tolerance the caller gave");
  assert.equal(verdictOf(-0.8, 0, true, { tolerance_abs: 0.5 }), "close");
  assert.equal(verdictOf(-2, 0, true, { tolerance_abs: 0.5 }), "mismatch");
  assert.equal(verdictOf(3, 0, false, { tolerance_abs: 5 }), "match", "levels too");
  assert.equal(verdictOf(-0.2, 0), "close");
  assert.equal(verdictOf(0.31, 0), "mismatch");
  assert.equal(verdictOf(0.2, 0, false), "mismatch", "a level has no percentage-point band");
});

test("an official zero never makes a non-zero claim a match unless the caller's tolerance says so", () => {
  for (const c of [0.0001, 0.01, 0.04, 0.06, -0.05]) {
    for (const percent of [true, false]) {
      for (const tol of [{}, { tolerance_pct: 50 }, { tolerance_abs: 0 }]) {
        assert.notEqual(verdictOf(c, 0, percent, tol), "match", `${c} ${percent} ${JSON.stringify(tol)}`);
      }
    }
  }
  assert.equal(verdictOf(0, 0), "match");
  assert.doesNotMatch(judge(0.4, 0, true, { tolerance_pct: 5 }).why + judge(9, 0, true, { tolerance_abs: 1 }).why, /Infinity|NaN|;/);
});

// ——— band edges (finding 10) ———

test("the same gap gets the same verdict whichever pair it comes from", () => {
  assert.equal(verdictOf(-7.6, -7.9), "close");
  assert.equal(verdictOf(-8.2, -7.9), "close");
  assert.equal(verdictOf(-1.8, -1.7, true, { tolerance_abs: 0.1 }), "match");
  const wrong: string[] = [];
  for (let i = -149; i <= 149; i++) {
    if (i === 0) continue;
    const o = i / 10;
    for (const s of [-1, 1]) {
      if (verdictOf((i + 3 * s) / 10, o) === "mismatch") wrong.push(`${o} 0.3`);
      if (verdictOf((i + 4 * s) / 10, o) !== "mismatch" && Math.abs(o) < 14) wrong.push(`${o} 0.4`);
      if (verdictOf((i + s) / 10, o, true, { tolerance_abs: 0.1 }) !== "match") wrong.push(`${o} 0.1`);
      if (verdictOf((i + 6 * s) / 10, o, true, { tolerance_abs: 0.2 }) !== "close") wrong.push(`${o} 0.2 x3`);
    }
  }
  assert.deepEqual(wrong, []);
  // Relative tolerances and large levels carry the same error.
  assert.equal(verdictOf(1.1, 1, false, { tolerance_pct: 10 }), "match");
  assert.equal(verdictOf(1.07, 1, false, { tolerance_pct: 7 }), "match");
  assert.equal(verdictOf(3.1, 1, true, { tolerance_abs: 0.7 }), "close", "0.7 x 3 is 2.1");
  assert.equal(verdictOf(1234567.9, 1234567.8, false, { tolerance_abs: 0.1 }), "match");
  // The rounding must not swallow a real gap past the edge.
  assert.equal(verdictOf(-7.599999, -7.9), "mismatch");
  assert.equal(verdictOf(1.100001, 1, false, { tolerance_pct: 10 }), "close");
});

// ——— negative tolerance (finding 26) ———

test("a negative tolerance is refused, and zero is accepted", async () => {
  stub({ wb: { "FP.CPI.TOTL.ZG": { BRB: { "2024": 1.4464 } } } });
  const p = { indicator: "inflation_cpi", country: "BRB", period: "2024", claimed_value: 1.4 };
  for (const bad of [{ tolerance_abs: -1 }, { tolerance_pct: -0.5 }]) {
    await assert.rejects(verifyStat(ctx(), { ...p, ...bad }), (e: unknown) => e instanceof ToolError && e.code === "invalid_parameter" && /must be 0 or more/.test(e.message));
  }
  assert.equal(calls.length, 0, "refused before any source is asked");
  assert.equal((await verifyStat(ctx(), { ...p, tolerance_abs: 0 })).verdict, "mismatch");
  assert.equal((await verifyStat(ctx(), p)).verdict, "match");
});

// ——— period labels (findings 14 and 23) ———

test("the 2024M05 month form is read as a month, and a label that is no period is refused", async () => {
  for (const s of ["2024M05", "2024M5", "2024-M05", "2024 m05", "202405", "2024-5", "2024-05"]) assert.equal(normalizePeriod(s), "2024-05", s);
  stub({});
  for (const s of ["2024-13", "2024-00", "2024M13", "202413", "20245", "2024M", "2024-", "2024-Q5", "2024Q"]) {
    await assert.rejects(verifyStat(ctx(), { indicator: "gdp_growth", country: "DEU", period: s, claimed_value: 1 }), (e: unknown) => e instanceof ToolError && /'period' should be a year/.test(e.message), s);
  }
  assert.equal(calls.length, 0);
});

// ——— which rows are percentages (finding 8) ———

test("Barbados rates are judged in percentage points and price indices are not", () => {
  const row = (id: string, unit?: string | null, name = "Retail Price Index (RPI) and Rate of Inflation: x") => isPercentSeries({ series_id: `caribstat/CBB/${id}`, name, unit });
  const RPI = "inflation-and-retail-price-index";
  assert.equal(row("interest-rates/e2#Treasury Bill Rate - Barbados*"), true);
  assert.equal(row("interest-rates/e1#Deposits: Savings", null), true);
  assert.equal(row(`${RPI}/inflation#12 MONTH MOVING AVERAGE[4]`), true);
  assert.equal(row(`${RPI}/inflation#POINT TO POINT[1]`), true);
  assert.equal(row(`${RPI}/jul2018-eop-rw#12-Month Inflation`), true);
  assert.equal(row(`${RPI}/jul2018-eop-rw#All Items`), false, "an index, though the table name says inflation");
  assert.equal(row(RPI + "/jul2018-eop-rw"), false);
  assert.equal(row("international-reserves/nda#NIR"), false);
  // A stated unit settles it, both ways.
  assert.equal(row("gross-domestic-product/a#Real growth", "%"), true);
  assert.equal(row(`${RPI}/jul2018-eop-rw#Moving average of the index`, "index"), false);
  assert.equal(row("commercial-banks-deposit-liabilities/x#Percent of deposits held", "BD$ millions"), false);
  // Other sources are read as before.
  assert.equal(isPercentSeries({ series_id: "dbnomics/IMF/WEO:latest/USA.NGDP_RPCH.pcent_change", name: "x" }), true);
  assert.equal(isPercentSeries({ series_id: "caribstat/ECCB/debt-to-gdp/AIA.a#X", name: "x", unit: "%" }), true);
  assert.equal(isPercentSeries({ series_id: "worldbank/SP.POP.TOTL", name: "Population, total" }), false);
});

test("a Barbados Treasury bill rate rounded to one decimal is a match", async () => {
  _clearMemCache();
  globalThis.fetch = (async (input: string) => String(input).includes("interest-rates/e2")
    ? json({
        source: "Central Bank of Barbados", source_id: "cbb", source_url: "https://www.centralbank.org.bb/", category: "interest-rates", sheet: "E2", publication_title: "Selected Interest Rates",
        country: { iso3: "BRB", name: "Barbados" }, periods: ["2026-09", "2026-10"], retrieved_at: "2026-11-28T00:00:00Z",
        series: [{ label: "Treasury Bill Rate - Barbados*", observations: [{ period: "2026-09", value: 0.67 }, { period: "2026-10", value: 0.66 }] }],
      })
    : json({}, 404)) as unknown as typeof fetch;
  const r = await verifyStat(ctx(), { indicator: "caribstat/CBB/interest-rates/e2#Treasury Bill Rate - Barbados*", period: "2026-10", claimed_value: 0.7 });
  assert.equal(r.official_value, 0.66);
  assert.equal(r.verdict, "match", r.explanation);
});

// ——— the previous edition (finding 9) ———

test("only a match on the previous WEO edition is called a revision", async () => {
  const world = (now: number, before: number): World => ({ dm: { GGXCNL_NGDP: { USA: { "2023": now, "2024": -7, "2031": -5 } } }, prev: { "2022": -4, "2023": before, "2024": -7 } });
  const ask = (claimed_value: number) => verifyStat(ctx(), { indicator: "fiscal_balance_gdp", country: "USA", period: "2023", claimed_value });
  // Near the previous edition (0.29 pp) and not on it. Nothing was revised.
  stub(world(-7.9, -7.887155));
  const near = await ask(-7.597155);
  assert.equal(near.verdict, "mismatch");
  assert.equal(near.revision_check?.status, "checked");
  assert.equal(near.revision_check?.matches_previous_vintage, false);
  assert.ok(!near.diagnostics.some((d) => /revised|revision/.test(d)), JSON.stringify(near.diagnostics));
  // On it.
  stub(world(-6.2, -7.9));
  const on = await ask(-7.85);
  assert.equal(on.revision_check?.matches_previous_vintage, true);
  assert.ok(on.diagnostics.some((d) => /has since been revised/.test(d)));
});

// ——— the hints beside a verdict (findings 12, 15, 17, 36) ———

const WB = (code: string, iso: string, row: Values): World => ({ wb: { [code]: { [iso]: row } } });

test("a claim that matches its own year is never told the year may be wrong", async () => {
  stub(WB("SL.UEM.TOTL.ZS", "FRA", { "2022": 7.303, "2023": 7.335, "2024": 7.41 }));
  const right = await verifyStat(ctx(), { indicator: "unemployment_rate", country: "FRA", period: "2023", claimed_value: 7.3 });
  assert.equal(right.verdict, "match");
  assert.deepEqual(right.diagnostics, []);
  stub(WB("SL.UEM.TOTL.ZS", "FRA", { "2022": 8.9, "2023": 7.335, "2024": 7.41 }));
  const misfiled = await verifyStat(ctx(), { indicator: "unemployment_rate", country: "FRA", period: "2023", claimed_value: 8.9 });
  assert.ok(misfiled.diagnostics.some((d) => /matches the 2022 figure/.test(d)));
});

test("a sign slip is named when the claim is rounded", async () => {
  const hints = async (official: number, claimed_value: number) => {
    stub(WB("SP.POP.GROW", "JPN", { "2023": official }));
    return (await verifyStat(ctx(), { indicator: "population_growth", country: "JPN", period: "2023", claimed_value })).diagnostics.join(" ");
  };
  assert.match(await hints(-0.4874, 0.5), /opposite sign/);
  assert.match(await hints(-1.2314, 1.2), /opposite sign/);
  assert.match(await hints(-3.349, 3.3), /opposite sign/);
  assert.doesNotMatch(await hints(-0.01, 0.05), /opposite sign/, "not close in size");
  assert.doesNotMatch(await hints(-1.2314, 1.5), /opposite sign/);
  assert.doesNotMatch(await hints(0.4874, 0.5), /opposite sign/);
});

test("a small level quoted to too few decimals keeps its verdict and is told why", async () => {
  const ask = async (claimed_value: number) => {
    stub(WB("FI.RES.TOTL.MO", "NLD", { "2023": 0.6346 }));
    return verifyStat(ctx(), { indicator: "reserves_months_imports", country: "NLD", period: "2023", claimed_value });
  };
  const rounded = await ask(0.6);
  assert.equal(rounded.verdict, "mismatch", "the published 5% band stands");
  assert.ok(rounded.diagnostics.some((d) => /rounds to this at the precision given\. Quote more decimals\./.test(d)));
  for (const c of [0.7, 1, 0.63]) assert.ok(!(await ask(c)).diagnostics.some((d) => /rounds to this/.test(d)), String(c));
});

test("a trillions claim that is also a little off still gets the scale hint", () => {
  const japan = 4_384_854_269_962;
  assert.match(scaleDiagnostics(4.2, japan).join(" "), /trillions/);
  assert.equal(scaleDiagnostics(4.2, japan).length, 1);
  assert.match(scaleDiagnostics(4200, japan).join(" "), /billions/);
  assert.deepEqual(scaleDiagnostics(3.0, japan), []);
  assert.deepEqual(scaleDiagnostics(0.92, 100), [], "percent and thousands keep the 2% test");
});

// ——— the year the World Bank has not reached (findings 13, 30, 31) ———

const GROWTH: World = {
  wb: {
    "NY.GDP.MKTP.KD.ZG": { AFG: { "2023": 2.27, "2024": 1.67 }, DEU: { "2023": -0.9, "2024": -0.5, "2025": 0.2 } },
    "FP.CPI.TOTL.ZG": { USA: { "2023": 4.1163, "2024": 2.9495 } },
  },
  dm: {
    NGDP_RPCH: { AFG: { "2024": 2.3, "2025": 1.5 }, DEU: { "2024": -0.4, "2025": 0.3, "2027": 1.1, "2031": 0.7 } },
    PCPIPCH: { USA: { "2023": 4.1, "2024": 3.5, "2025": 2.7, "2026": 3.1, "2031": 2.2 } },
  },
  prev: { "2024": 2.3, "2025": 1.6, "2026": 2, "2027": 1.3 },
};

test("a year only the IMF has is judged on the IMF's figure, and says so", async () => {
  stub(GROWTH);
  const r = await verifyStat(ctx(), { indicator: "gdp_growth", country: "Afghanistan", period: "2025", claimed_value: 2.0 });
  assert.equal(r.verdict, "mismatch");
  assert.equal(r.official_value, 1.5);
  assert.equal(r.series.id, "imf/NGDP_RPCH");
  assert.equal(r.fallback_used, true);
  assert.equal(r.is_projection, false);
  assert.equal(r.observation_status, "estimate_or_actual");
  assert.match(r.citation.source, /International Monetary Fund/);
  assert.match(r.explanation, /The World Bank has no figure for 2025, so this is judged against the IMF's\./);
  assert.ok(r.notes.some((n) => /World Bank WDI does not have this.*served from IMF DataMapper API/.test(n)));
  assert.equal(r.revision_check?.previous_value, 1.6, "the previous edition is still consulted");
  // The same figure get_indicator gives for the year.
  stub(GROWTH);
  const g = await getIndicator(ctx(), "gdp_growth", "Afghanistan", { start: "2025", end: "2025" });
  assert.equal(g.observations[0].value, r.official_value);
  assert.equal(g.series_id, r.series.id);
});

test("a forecast claim is checked against the IMF projection and labelled one", async () => {
  stub(GROWTH);
  const r = await verifyStat(ctx(), { indicator: "gdp_growth", country: "DEU", period: "2027", claimed_value: 1.2 });
  assert.equal(r.verdict, "close");
  assert.equal(r.is_projection, true);
  assert.equal(r.observation_status, "projection");
  assert.match(r.explanation, /official \(IMF WEO projection\) 1\.1/);
});

test("inflation for 2025 is served by the IMF, and 2024 stays with the World Bank", async () => {
  stub(GROWTH);
  const y25 = await verifyStat(ctx(), { indicator: "inflation_cpi", country: "USA", period: "2025", claimed_value: 2.7 });
  assert.equal(y25.verdict, "match");
  assert.equal(y25.series.id, "imf/PCPIPCH");
  assert.equal(y25.fallback_used, true);
  stub(GROWTH);
  const y24 = await verifyStat(ctx(), { indicator: "inflation_cpi", country: "USA", period: "2024", claimed_value: 2.9 });
  assert.equal(y24.verdict, "match");
  assert.equal(y24.official_value, 2.9495);
  assert.equal(y24.series.id, "worldbank/FP.CPI.TOTL.ZG");
  assert.equal(y24.fallback_used, undefined);
  assert.equal(hosts("imf.org"), 0, "the IMF is not asked for a year the World Bank has");
  stub(GROWTH);
  const g = await getIndicator(ctx(), "inflation_cpi", "USA", { start: "2025", end: "2025" });
  assert.equal(g.observations[0].value, 2.7);
  assert.equal(g.fallback_used, true);
});

test("strict_source, an early year and a year nobody has are still cannot_verify", async () => {
  stub(GROWTH);
  const strict = await verifyStat(ctx(), { indicator: "gdp_growth", country: "AFG", period: "2025", claimed_value: 1.5, strict_source: true });
  assert.equal(strict.verdict, "cannot_verify");
  assert.equal(strict.fallback_used, undefined);
  assert.equal(hosts("imf.org"), 0);
  stub(GROWTH);
  const early = await verifyStat(ctx(), { indicator: "gdp_growth", country: "DEU", period: "1950", claimed_value: 1 });
  assert.equal(early.verdict, "cannot_verify");
  assert.equal(calls.length, 1, "the WEO starts in 1980, so there is nothing to ask for");
  stub(GROWTH);
  const nobody = await verifyStat(ctx(), { indicator: "gdp_growth", country: "DEU", period: "1995", claimed_value: 1 });
  assert.equal(nobody.verdict, "cannot_verify");
  assert.equal(nobody.series.id, "worldbank/NY.GDP.MKTP.KD.ZG");
  assert.match(nobody.explanation, /The IMF's imf\/NGDP_RPCH has none either\./);
  assert.equal(hosts("db.nomics"), 0);
});

test("an IMF that does not answer is an outage, never a missing figure", async () => {
  stub({ ...GROWTH, dmStatus: 503 });
  const r = await verifyStat(ctx(), { indicator: "gdp_growth", country: "AFG", period: "2025", claimed_value: 1.5 });
  assert.equal(r.verdict, "cannot_verify");
  assert.equal(r.official_value, null);
  assert.match(r.explanation, /did not answer this request, so it may hold a figure/);
  assert.doesNotMatch(r.explanation, /none either/);
});

const ISOS = ["USA", "GBR", "CAN", "AUS", "JPN", "CHE", "SWE", "NOR", "DNK", "NZL", "BRA", "MEX", "IND", "ZAF", "KOR"];
const env = { ASSETS: { fetch: async () => new Response("") }, BASE_URL: "https://statcite.test" } as unknown as Env;

test("15 claims that all need the IMF stay inside 50 subrequests", async () => {
  const each = <T>(v: T) => Object.fromEntries(ISOS.map((i) => [i, v]));
  const wb = { "NY.GDP.MKTP.KD.ZG": each({ "2023": 2, "2024": 3 }), "FP.CPI.TOTL.ZG": each({ "2023": 2, "2024": 3 }) };
  const dm = { NGDP_RPCH: each({ "2024": 3, "2025": 4, "2031": 5 }), PCPIPCH: each({ "2024": 3, "2025": 4, "2031": 5 }) };
  const prev = { "2024": 3, "2025": 4.5 };
  const run = async (w: World, claims: object[]) => {
    stub(w);
    const res = await handleRequest(new Request("https://statcite.test/v1/verify_claims", { method: "POST", headers: h, body: JSON.stringify({ claims }) }), env);
    return (await res.json()) as any;
  };
  const claims = (indicator: string, claimed_value: number, period = "2025") => ISOS.map((country) => ({ indicator, country, period, claimed_value }));

  const right = await run({ wb, dm, prev }, claims("gdp_growth", 4));
  assert.equal(right.summary.match, 15, JSON.stringify(right.summary));
  assert.equal(hosts("datamapper"), 2, "one payload and one edition table for the whole batch");
  assert.equal(calls.length, 17);

  // Every claim wrong, so each also looks up the previous edition.
  const wrong = await run({ wb, dm, prev }, claims("gdp_growth", 90));
  assert.equal(wrong.summary.mismatch, 15);
  assert.equal(wrong.results.filter((r: any) => r.verification.revision_check.status === "checked").length, 15);
  assert.ok(calls.length <= 50, String(calls.length));

  // The worst cases: the previous edition is unreachable, or the IMF is.
  for (const w of [{ wb, dm, prevDown: true }, { wb, dmStatus: 503 }, { wb, dm }, { wb, dmStatus: 503, prevDown: true }] as World[]) {
    for (const c of [claims("gdp_growth", 90), claims("gdp_growth", 90, "1995"), [...claims("gdp_growth", 90).slice(0, 8), ...claims("inflation_cpi", 90).slice(8)]]) {
      const r = await run(w, c);
      assert.equal(r.summary.error, 0, JSON.stringify(r.summary));
      assert.ok(calls.length <= 50, `${calls.length} calls for ${JSON.stringify({ down: w.dmStatus, prevDown: w.prevDown })}`);
    }
  }
});
