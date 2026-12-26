// How a caller's numbers, years and indicator names are read, on REST and MCP.
//
// Live on 1.18.1: a blank claimed_value was judged as a claim of 0 and came back
// "mismatch", true was read as 1, MCP took start_year 20 as a year, "gdp-growth"
// worked on one route only, a batch note credited an ECCB figure to the IMF, and
// /v1/status said a cached probe could not be mistaken for a fresh one.

import { test } from "node:test";
import assert from "node:assert/strict";
import { call, installFetchStub, mcpTool, unmatchedUrls } from "./helpers.ts";
import { _clearReviewsBackoff } from "../src/adapters/caribstat.ts";
import { readNumber, readYear, indicatorKey } from "../src/tools.ts";

const CLAIM = { indicator: "inflation_cpi", country: "BRB", period: "2024" };
const VERIFY = "/v1/verify?indicator=inflation_cpi&country=BRB&period=2024";
const NOT_NUMBERS = [true, false, [], [5], {}, "0x1", "0b1", "1,234", "4.1%", "one", "Infinity", "1e999", "1 2", "."];
const BLANKS = ["", " ", "\t"];

async function rest(path: string): Promise<{ status: number; body: any }> {
  const r = await call(path);
  return { status: r.status, body: await r.json() };
}

/** The stub from helpers.ts, plus one ECCB table that shades 2026. */
function stubWithEccb(): void {
  installFetchStub();
  _clearReviewsBackoff();
  const base = globalThis.fetch;
  const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { "content-type": "application/json" } });
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.includes("/data/reviews.json")) return json({ version: 1, reviews: [] });
    if (!url.includes("caribstat")) return base(input);
    return json({
      source: "Eastern Caribbean Central Bank", source_id: "eccb",
      source_url: "https://www.eccb-centralbank.org/statistics", table_id: "t", table_title: "T",
      country: { iso3: "AIA", name: "Anguilla" }, frequency: "a", periods: ["2025", "2026"], future_periods: ["2026"],
      series: [{ label: "Row", unit: "EC$M", observations: [{ period: "2025", value: 100 }, { period: "2026", value: 200 }] }],
      retrieved_at: "2026-11-06T00:00:00Z",
    });
  }) as typeof fetch;
}

// ——— Numbers (findings 18 and 21) ———

test("readNumber: a number or a plain decimal string is read, a blank is absent, the rest is refused", () => {
  for (const [v, n] of [[0, 0], [-1.5, -1.5], ["0", 0], ["2.5", 2.5], [" 4.1 ", 4.1], ["-3", -3], ["+3", 3], [".5", 0.5], ["5.", 5], ["1e3", 1000]] as const) {
    assert.equal(readNumber(v), n, JSON.stringify(v));
  }
  for (const v of [undefined, null, ...BLANKS]) assert.equal(readNumber(v), undefined, JSON.stringify(v));
  for (const v of [...NOT_NUMBERS, NaN, Infinity]) assert.equal(readNumber(v), null, JSON.stringify(v));
});

test("readNumber answers a very long digit string quickly", () => {
  const started = Date.now();
  assert.equal(readNumber("1".repeat(200_000) + "x"), null);
  assert.ok(Date.now() - started < 200);
});

test("verify_stat never judges a blank or non-numeric claimed_value", async () => {
  installFetchStub();
  for (const claimed_value of [...BLANKS, ...NOT_NUMBERS]) {
    const { isError, payload } = await mcpTool("verify_stat", { ...CLAIM, claimed_value });
    assert.equal(isError, true, JSON.stringify(claimed_value));
    assert.equal(payload.verdict, undefined);
    assert.match(payload.error, /'claimed_value'/);
  }
  assert.equal(unmatchedUrls.length, 0);
});

test("verify_claims never judges a blank or non-numeric claimed_value, and names the claim", async () => {
  installFetchStub();
  for (const claimed_value of [...BLANKS, ...NOT_NUMBERS]) {
    const claims = [{ ...CLAIM, claimed_value: 1.4 }, { ...CLAIM, claimed_value }];
    const { isError, payload } = await mcpTool("verify_claims", { claims });
    assert.equal(isError, true, JSON.stringify(claimed_value));
    assert.match(payload.error, /claims\[1\]\.claimed_value/);
    const r = await call("/v1/verify_claims", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ claims }) });
    assert.equal(r.status, 422);
    assert.match(((await r.json()) as any).error.message, /claims\[1\]\.claimed_value/);
  }
});

test("a zero and a number sent as a string are still judged", async () => {
  installFetchStub();
  for (const claimed_value of [0, "0"]) {
    const { payload } = await mcpTool("verify_stat", { ...CLAIM, claimed_value });
    assert.equal(payload.verdict, "mismatch");
    assert.equal(payload.claimed_value, 0);
  }
  const one = await mcpTool("verify_stat", { ...CLAIM, claimed_value: "1.4" });
  assert.equal(one.payload.verdict, "match");
  const batch = await mcpTool("verify_claims", { claims: [{ ...CLAIM, claimed_value: "1.4" }, { ...CLAIM, claimed_value: 0 }] });
  assert.deepEqual([batch.payload.summary.match, batch.payload.summary.mismatch], [1, 1]);
  assert.equal((await rest(`${VERIFY}&value=1.4`)).body.verdict, "match");
});

test("a blank tolerance is unset, not a tolerance of 0, and a non-numeric one is refused", async () => {
  installFetchStub();
  for (const key of ["tolerance_abs", "tolerance_pct"]) {
    for (const blank of BLANKS) {
      const one = await mcpTool("verify_stat", { ...CLAIM, claimed_value: 1.4, [key]: blank });
      assert.equal(one.payload.verdict, "match", `${key} ${JSON.stringify(blank)}`);
      const batch = await mcpTool("verify_claims", { claims: [{ ...CLAIM, claimed_value: 1.4, [key]: blank }] });
      assert.equal(batch.payload.summary.match, 1);
      const r = await rest(`${VERIFY}&value=1.4&${key}=${encodeURIComponent(blank)}`);
      assert.equal(r.body.verdict, "match");
    }
    const bad = await mcpTool("verify_stat", { ...CLAIM, claimed_value: 1.4, [key]: false });
    assert.equal(bad.isError, true);
    assert.ok(bad.payload.error.includes(`'${key}'`));
    // A real 0 is still a tolerance of 0.
    const zero = await mcpTool("verify_stat", { ...CLAIM, claimed_value: 1.4, [key]: 0 });
    assert.equal(zero.payload.verdict, "mismatch");
  }
});

test("REST refuses a blank or non-decimal number and names the parameter", async () => {
  installFetchStub();
  for (const v of ["", "%20", "0x1", "1,234", "4.1%25"]) {
    const r = await rest(`${VERIFY}&value=${v}`);
    assert.equal(r.status, 400, v);
    assert.match(r.body.error.message, /'value'/);
  }
  const fx = await rest("/v1/fx?amount=%20&from=USD&to=BBD");
  assert.equal(fx.status, 400);
  assert.match(fx.body.error.message, /'amount'/);
});

test("fx_convert and inflation_adjust refuse a blank amount instead of converting 0", async () => {
  installFetchStub();
  for (const amount of ["", " ", true, []]) {
    const fx = await mcpTool("fx_convert", { amount, from: "USD", to: "BBD" });
    assert.equal(fx.isError, true, JSON.stringify(amount));
    assert.match(fx.payload.error, /'amount'/);
    const adj = await mcpTool("inflation_adjust", { amount, from_year: 1995, to_year: 2024 });
    assert.equal(adj.isError, true, JSON.stringify(amount));
    assert.match(adj.payload.error, /'amount'/);
  }
  assert.equal((await mcpTool("fx_convert", { amount: "100", from: "USD", to: "BBD" })).payload.converted_amount, 200);
});

// ——— Years and indicator spellings (finding 27) ———

test("MCP refuses a year bound that is not a 4-digit year, as REST does", async () => {
  installFetchStub();
  const tools = [["get_indicator", { indicator: "inflation_cpi", country: "BRB" }], ["get_series", { series_id: "worldbank/FP.CPI.TOTL.ZG", country: "BRB" }]] as const;
  const paths = ["/v1/indicator/inflation_cpi?country=BRB", "/v1/series?id=worldbank/FP.CPI.TOTL.ZG&country=BRB"];
  for (const key of ["start_year", "end_year"]) {
    for (const y of [20, -5, 2020.5, 20201, "20", "abc", true]) {
      for (const [name, args] of tools) {
        const { isError, payload } = await mcpTool(name, { ...args, [key]: y });
        assert.equal(isError, true, `${name} ${key} ${y}`);
        assert.equal(payload.code, "invalid_parameter");
        assert.ok(payload.error.includes(`'${key}' must be a 4-digit year`), payload.error);
      }
      for (const p of paths) {
        const r = await rest(`${p}&${key}=${y}`);
        assert.equal(r.status, 400);
        assert.ok(r.body.error.message.includes(`'${key}' must be a 4-digit year`));
      }
    }
  }
});

test("a blank year bound is unset, and a good one gives the same window on MCP and REST", async () => {
  installFetchStub();
  const periods = (b: any) => b.observations.map((o: any) => o.period);
  const all = periods((await mcpTool("get_indicator", { indicator: "inflation_cpi", country: "BRB" })).payload);
  for (const blank of BLANKS) {
    const m = await mcpTool("get_indicator", { indicator: "inflation_cpi", country: "BRB", start_year: blank, end_year: blank });
    assert.deepEqual(periods(m.payload), all);
    const s = encodeURIComponent(blank);
    assert.deepEqual(periods((await rest(`/v1/indicator/inflation_cpi?country=BRB&start_year=${s}&end_year=${s}`)).body), all);
  }
  const viaRest = periods((await rest("/v1/indicator/inflation_cpi?country=BRB&start_year=2016&end_year=2018")).body);
  assert.equal(viaRest.length, 3);
  for (const [a, b] of [[2016, 2018], ["2016", "2018"]]) {
    const m = await mcpTool("get_indicator", { indicator: "inflation_cpi", country: "BRB", start_year: a, end_year: b });
    assert.deepEqual(periods(m.payload), viaRest);
  }
  assert.equal(readYear(2020), "2020");
  assert.equal(readYear("0020"), null);
});

test("an indicator key is found however it is typed, on every route and tool", async () => {
  assert.equal(indicatorKey("GDP Growth"), "gdp_growth");
  assert.equal(indicatorKey("worldbank/NY.GDP.MKTP.KD.ZG"), "worldbank/NY.GDP.MKTP.KD.ZG");
  assert.equal(indicatorKey("No Such-Key"), "No Such-Key", "an unknown key is quoted back as typed");
  for (const spelling of ["inflation-cpi", "Inflation CPI", " INFLATION_CPI "]) {
    installFetchStub();
    const q = encodeURIComponent(spelling);
    const args = { ...CLAIM, indicator: spelling, claimed_value: 1.4 };
    assert.equal((await mcpTool("verify_stat", args)).payload.verdict, "match", spelling);
    const batch = await mcpTool("verify_claims", { claims: [args] });
    assert.equal(batch.payload.summary.match, 1);
    assert.equal(batch.payload.results[0].claim.indicator, spelling, "the claim is echoed as sent");
    assert.equal((await mcpTool("get_indicator", { indicator: spelling, country: "BRB" })).isError, false);
    assert.equal((await mcpTool("get_series", { series_id: spelling, country: "BRB" })).isError, false);
    assert.equal((await mcpTool("compare_sources", { indicator: spelling, country: "BRB" })).isError, false);
    assert.equal((await rest(`/v1/verify?indicator=${q}&country=BRB&period=2024&value=1.4`)).body.verdict, "match");
    for (const p of [`/v1/indicator/${q}?country=BRB`, `/v1/series?id=${q}&country=BRB`, `/v1/compare?indicator=${q}&country=BRB`]) {
      assert.equal((await rest(p)).status, 200, p);
    }
  }
  const bad = await rest("/v1/verify?indicator=gdp-growthh&country=BRB&period=2024&value=1");
  assert.equal(bad.body.error.code, "unknown_indicator");
  assert.match(bad.body.error.message, /gdp-growthh/);
});

test("usage is recorded under the registry key, however it was typed", async () => {
  installFetchStub();
  const lines: string[] = [];
  const log = console.error;
  console.error = (...a: unknown[]) => { lines.push(a.join(" ")); };
  try {
    await mcpTool("get_indicator", { indicator: "Inflation CPI", country: "BRB" });
    await call(`${VERIFY.replace("inflation_cpi", "inflation-cpi")}&value=1.4`);
  } finally {
    console.error = log;
  }
  const usage = lines.filter((l) => l.includes("STATCITE_USAGE"));
  assert.equal(usage.length, 2, lines.join("\n"));
  for (const l of usage) assert.match(l, /"inflation_cpi"/);
});

// ——— The batch note (finding 16) ———

test("the batch note credits an ECCB shaded period to the ECCB and an IMF projection to the IMF", async () => {
  const eccb = { indicator: "caribstat/ECCB/total-public-sector-debt/AIA.a#Row", period: "2026", claimed_value: 200 };
  const imf = { indicator: "govt_debt_gdp", country: "USA", period: "2027", claimed_value: 128.6 };
  const IMF_NOTE = "1 claim(s) verified against IMF WEO/Fiscal Monitor projections, not outturns.";
  const ECCB_NOTE = "1 claim(s) verified against periods the ECCB shades as future data, not final figures.";
  const note = async (claims: unknown[]) => {
    stubWithEccb();
    const { payload } = await mcpTool("verify_claims", { claims });
    assert.equal(payload.summary.match, claims.length, JSON.stringify(payload.results));
    return payload.note;
  };
  assert.equal(await note([eccb]), ECCB_NOTE);
  assert.equal(await note([imf]), IMF_NOTE);
  assert.equal(await note([eccb, imf]), `${IMF_NOTE} ${ECCB_NOTE}`);
  assert.equal(await note([{ ...eccb, period: "2025", claimed_value: 100 }]), undefined);
});

// ——— /v1/status (finding 59) ———

test("/v1/status does not claim that a green row is always a fresh measurement", async () => {
  installFetchStub();
  globalThis.fetch = (async () => new Response("{}", { status: 200, headers: { "content-type": "application/json", age: "60" } })) as typeof fetch;
  const first = (await rest("/v1/status")).body;
  // An edge-cached reply looks like this one, so the note has to say so.
  assert.equal(first.upstreams.ecb_data.cached, false);
  assert.doesNotMatch(first.note, /never mistaken for a fresh measurement/);
  assert.match(first.note, /Cloudflare's cache/);
  assert.match(first.note, /very small ms with cached:false/);
  const second = (await rest("/v1/status")).body;
  assert.deepEqual([second.upstreams.ecb_data.cached, second.upstreams.ecb_data.ms], [true, null]);
});
