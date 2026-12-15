// published_parameter_ranges: static, cited IMF parameter estimates and ranges.
//
// What these tests hold, each one a property a mutation has to break:
//   - every figure matches a literal copied from the verified research notes
//     of 12 December 2026 (value_text, low, high, point, approximate, pages),
//     and the entry count is pinned, so any later edit to the data shows up.
//   - low, high and point restate value_text and nothing else.
//   - every entry cites an IMF URL, title, year, a page or a section, the
//     reading date and the basis imf_published.
//   - the ECCU 24-quarter figures stay point estimates, the EME multipliers
//     name the study they restate, the regional pass-through horizon is marked
//     believed, and the chapter's summary of WP/13/117 is never served.
//   - filters work, unknown values are refused with the accepted list, no
//     upstream request is made, the tool is listed on /lab/mcp and /all/mcp
//     only, and it weighs nothing in the batch work budget.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { handleRequest, type Env } from "../src/index.ts";
import { _clearMemCache } from "../src/core/upstream.ts";
import { IMF_VINTAGE_FLOWS } from "../src/core/series.ts";
import { LAB_TOOLS } from "../src/lab-tools.ts";
import {
  PUBLISHED_PARAMETERS,
  PUBLISHED_PARAMETER_NOTES,
  PARAMETER_FAMILIES,
  PARAMETER_SCOPES,
  publishedParameterRanges,
} from "../src/core/parameter-ranges.ts";

const env: Env = {
  ASSETS: { fetch: async () => new Response("site") },
  BASE_URL: "https://statcite.test",
} as unknown as Env;

const TOOL = "published_parameter_ranges";
const LAB_ROUTES = ["/lab/mcp", "/all/mcp"];

let calls: string[] = [];
function installStub(): void {
  _clearMemCache();
  calls = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    calls.push(url);
    return new Response(JSON.stringify({ error: "unstubbed " + url }), { status: 599 });
  }) as typeof fetch;
}

async function rpc(path: string, body: unknown): Promise<{ status: number; text: string; json: any }> {
  const res = await handleRequest(
    new Request(`https://statcite.test${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify(body),
    }),
    env,
  );
  const text = await res.text();
  return { status: res.status, text, json: JSON.parse(text) };
}

async function tool(path: string, args: Record<string, unknown>): Promise<{ payload: any; isError: boolean; rpc: any }> {
  const r = await rpc(path, { jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: TOOL, arguments: args } });
  const t = r.json?.result?.content?.[0]?.text;
  return { payload: t ? JSON.parse(t) : undefined, isError: Boolean(r.json?.result?.isError), rpc: r.json };
}

// --- Transcription ---
//
// Each row is copied from docs/06_plan/A-093-parameter-ranges-research-2026-12-12.md
// (gitignored). value_text keeps the file's characters: U+2212 minus, en dash
// ranges, "about", "around" and "½". A reading of the IMF
// eLibrary text on 2026-12-12 overrides the notes where they differed (the
// WP/21/229 averages, Suriname, WP/17/4 Table 3, WP/16/240 regions and
// WP/13/117 horizons). Columns: id, value_text, low, high, point,
// approximate, printed page, PDF page.

type Row = [string, string, number | null, number | null, number | null, boolean, string | null, number | null];

const EXPECTED: Row[] = [
  // Entry 1: Batini et al. (2014), Table 6, p.13/PDF15.
  ["batini2014_low_bucket", "0.1–0.3", 0.1, 0.3, null, false, "13", 15],
  ["batini2014_medium_bucket", "0.4–0.6", 0.4, 0.6, null, false, "13", 15],
  ["batini2014_high_bucket", "0.7–1.0", 0.7, 1.0, null, false, "13", 15],
  // Entry 2: same note, p.14/PDF16.
  ["batini2014_cycle_adjustment", "−0.4 to +0.6", -0.4, 0.6, null, false, "14", 16],
  ["batini2014_monetary_adjustment", "0 to 0.3", 0, 0.3, null, false, "14", 16],
  ["batini2014_scaled_range", "about 0 to 2", 0, 2, null, true, "14", 16],
  // Entry 3: same note, p.6/PDF8.
  ["batini2014_eme_spending", "0.1 to 0.3", 0.1, 0.3, null, false, "6", 8],
  ["batini2014_eme_revenue", "0.2 to 0.4", 0.2, 0.4, null, false, "6", 8],
  // Entry 4: WP/13/117, p.11/PDF12.
  ["eccu2013_consumption_impact", "0.20", null, null, 0.2, false, "11", 12],
  ["eccu2013_consumption_one_year", "about 0.42", null, null, 0.42, true, "11", 12],
  ["eccu2013_investment_impact", "0.12", null, null, 0.12, false, "11", 12],
  ["eccu2013_investment_four_quarters", "0.37", null, null, 0.37, false, "11", 12],
  ["eccu2013_investment_four_years", "about 0.44", null, null, 0.44, true, "11", 12],
  ["eccu2013_taxes_impact", "about −0.5", null, null, -0.5, true, "11", 12],
  // Entry 5: same paper, p.13/PDF14 and p.15/PDF16.
  ["eccu2013_investment_model_baseline", "0.62", null, null, 0.62, false, "13", 14],
  ["eccu2013_investment_model_taxes_first", "0.63", null, null, 0.63, false, "15", 16],
  ["eccu2013_investment_model_consumption_first", "0.59", null, null, 0.59, false, "15", 16],
  ["eccu2013_investment_model_fed_funds", "0.54", null, null, 0.54, false, "15", 16],
  ["eccu2013_investment_model_conclusion", "0.60", null, null, 0.6, false, "15", 16],
  // Entry 6: Narita (2014), HTML, no page numbers.
  ["narita2014_spending_impact", "0.13", null, null, 0.13, false, null, null],
  ["narita2014_spending_peak", "0.6", null, null, 0.6, false, null, null],
  ["narita2014_spending_24q", "0.53", null, null, 0.53, false, null, null],
  ["narita2014_tax_impact", "−0.51", null, null, -0.51, false, null, null],
  ["narita2014_tax_long_run", "0.62", null, null, 0.62, false, null, null],
  ["narita2014_low_debt", "0.77", null, null, 0.77, false, null, null],
  // Entry 7: WP/17/4, p.10/PDF11 and Table 3 p.12/PDF13.
  ["dudine_jalles2017_short_run_range", "between 0.96 and 1.2", 0.96, 1.2, null, false, "10", 11],
  ["dudine_jalles2017_long_run_advanced", "1.06", null, null, 1.06, false, "10", 11],
  ["dudine_jalles2017_long_run_emerging_low_income", "1.15", null, null, 1.15, false, "10", 11],
  ["dudine_jalles2017_table3_advanced", "1.06", null, null, 1.06, false, "12", 13],
  ["dudine_jalles2017_table3_emerging", "1.21", null, null, 1.21, false, "12", 13],
  ["dudine_jalles2017_table3_low_income", "0.96", null, null, 0.96, false, "12", 13],
  // Entry 8: Country Report 19/392, p.3/PDF4 para 6.
  ["suriname2019_six_months_1980_2019", "around 0.4", null, null, 0.4, true, "3", 4],
  ["suriname2019_one_year_1980_2019", "0.6", null, null, 0.6, true, "3", 4],
  ["suriname2019_six_months_2000_2019", "around 0.6", null, null, 0.6, true, "3", 4],
  ["suriname2019_one_year_2000_2019", "0.7", null, null, 0.7, true, "3", 4],
  // Entry 9: WP/16/240, p.12/PDF12.
  ["carriere_swallow2016_advanced", "0.13", null, null, 0.13, false, "12", 12],
  ["carriere_swallow2016_emerging", "0.39", null, null, 0.39, false, "12", 12],
  ["carriere_swallow2016_asia", "0.2", null, null, 0.2, false, "12", 12],
  ["carriere_swallow2016_latin_america", "0.28", null, null, 0.28, false, "12", 12],
  ["carriere_swallow2016_europe", "0.5", null, null, 0.5, false, "12", 12],
  // Entry 10: WP/21/229, p.10/PDF10, p.11/PDF11, p.12/PDF12.
  ["moreno_badia2021_average_em", "−8½", null, null, -8.5, false, "10", 10],
  ["moreno_badia2021_average_lidc", "−9½", null, null, -9.5, false, "10", 10],
  ["moreno_badia2021_iqr_pre_gfc", "about 11", null, null, 11, true, "11", 11],
  ["moreno_badia2021_iqr_post_gfc", "about 6½", null, null, 6.5, true, "11", 11],
  ["moreno_badia2021_persistence", "0.3 to 0.4", 0.3, 0.4, null, false, "12", 12],
  ["moreno_badia2021_within_country_sd", "about 10", null, null, 10, true, "12", 12],
];

const URL_BY_PREFIX: Record<string, string> = {
  batini2014_: "https://www.imf.org/external/pubs/ft/tnm/2014/tnm1404.pdf",
  eccu2013_: "https://www.imf.org/external/pubs/ft/wp/2013/wp13117.pdf",
  narita2014_: "https://www.elibrary.imf.org/display/book/9781484369142/ch08.xml",
  dudine_jalles2017_: "https://www.imf.org/-/media/files/publications/wp/wp1704.pdf",
  suriname2019_: "https://www.imf.org/-/media/files/publications/cr/2019/1surea2019002.pdf",
  carriere_swallow2016_: "https://www.imf.org/external/pubs/ft/wp/2016/wp16240.pdf",
  moreno_badia2021_: "https://www.imf.org/-/media/files/publications/wp/2021/english/wpiea2021229-print-pdf.pdf",
};

const NUMBER_BY_PREFIX: Record<string, string | null> = {
  batini2014_: "14/04",
  eccu2013_: "WP/13/117",
  narita2014_: null,
  dudine_jalles2017_: "WP/17/4",
  suriname2019_: "19/392",
  carriere_swallow2016_: "WP/16/240",
  moreno_badia2021_: "WP/21/229",
};

const byId = new Map(PUBLISHED_PARAMETERS.map((p) => [p.id, p]));
function entry(id: string) {
  const p = byId.get(id);
  assert.ok(p, `no entry ${id}`);
  return p!;
}
function prefixOf(id: string): string {
  const k = Object.keys(URL_BY_PREFIX).find((p) => id.startsWith(p));
  assert.ok(k, `id ${id} has no known source prefix`);
  return k!;
}
function allText(p: object): string {
  return JSON.stringify(p);
}

test("the data holds exactly the 46 transcribed figures, in order, each as printed", () => {
  assert.equal(PUBLISHED_PARAMETERS.length, 46);
  assert.equal(EXPECTED.length, 46);
  assert.deepEqual(PUBLISHED_PARAMETERS.map((p) => p.id), EXPECTED.map((r) => r[0]));
  assert.equal(new Set(PUBLISHED_PARAMETERS.map((p) => p.id)).size, 46, "ids must be unique");
  for (const [id, text, low, high, point, approx, page, pdf] of EXPECTED) {
    const p = entry(id);
    assert.equal(p.value_text, text, `${id} value_text`);
    assert.equal(p.low, low, `${id} low`);
    assert.equal(p.high, high, `${id} high`);
    assert.equal(p.point, point, `${id} point`);
    assert.equal(p.approximate, approx, `${id} approximate`);
    assert.equal(p.source.printed_page, page, `${id} printed page`);
    assert.equal(p.source.pdf_page, pdf, `${id} PDF page`);
    assert.equal(p.source.url, URL_BY_PREFIX[prefixOf(id)], `${id} url`);
    assert.equal(p.source.number, NUMBER_BY_PREFIX[prefixOf(id)], `${id} series number`);
  }
});

/** Numbers in a printed figure: U+2212 and + signs, decimals, and ½. */
function numbersIn(text: string): number[] {
  const out: number[] = [];
  for (const m of text.matchAll(/([−+-]?)(\d+(?:\.\d+)?)?(½)?/g)) {
    if (!m[2] && !m[3]) continue;
    const mag = (m[2] ? Number(m[2]) : 0) + (m[3] ? 0.5 : 0);
    out.push(m[1] === "−" || m[1] === "-" ? -mag : mag);
  }
  return out;
}

test("low, high and point restate value_text exactly, and each entry is a range or a point, never both", () => {
  for (const p of PUBLISHED_PARAMETERS) {
    const nums = numbersIn(p.value_text);
    const isRange = p.low !== null && p.high !== null;
    const isPoint = p.point !== null;
    assert.ok(isRange !== isPoint, `${p.id} must be either a range or a point`);
    if (isRange) {
      assert.equal(p.point, null, p.id);
      assert.deepEqual(nums, [p.low, p.high], `${p.id}: ${p.value_text}`);
      assert.ok(p.low! <= p.high!, p.id);
    } else {
      assert.equal(p.low, null, p.id);
      assert.equal(p.high, null, p.id);
      assert.deepEqual(nums, [p.point], `${p.id}: ${p.value_text}`);
    }
    assert.equal(p.approximate, /\b(about|around)\b/.test(p.value_text) || p.id.startsWith("suriname2019_one_year_"), `${p.id}: approximate must follow about or around in value_text, apart from the labelled Suriname reading`);
  }
});

test("numbers stated in the conditions, samples and caveats match the research notes", () => {
  const b = allText(entry("batini2014_low_bucket"));
  for (const s of ["30 per cent of domestic demand", "five-year average", "0.8–1", "Botero", "0.40 of GDP", "fixed or quasi-fixed", "100 per cent of GDP for advanced economies", "below 40 per cent for emerging market economies", "revenue administration", "0–3 low, 3 or 4 medium, 4–6 large", "overlap on purpose", "score 1", "ECCU", "studies of advanced economies", "low-multiplier bucket", "p.11, PDF p.13", "p.12, PDF p.14", "p.14, PDF p.16"]) {
    assert.ok(b.includes(s), `entry 1 lacks '${s}'`);
  }
  assert.ok(allText(entry("batini2014_high_bucket")).includes("Table 6 labels this bucket High. The score bands on p.12 (PDF p.14) call the same band large."));
  assert.match(entry("batini2014_high_bucket").parameter, /High bucket in Table 6/);
  assert.match(entry("batini2014_low_bucket").source.note ?? "", /14\/03/);
  assert.ok(allText(entry("batini2014_cycle_adjustment")).includes("M = M_NT × (1+Cycle) × (1+Mon)"));
  assert.ok(allText(entry("batini2014_cycle_adjustment")).includes("Footnote 22 on p.13"));
  const e4 = entry("eccu2013_consumption_impact");
  assert.deepEqual(e4.interval, { kind: "95 per cent confidence interval", text: "−0.13 to 0.54", low: -0.13, high: 0.54 });
  for (const s of ["Eight ECCU members", "1994:Q1 to 2009:Q4", "p.5, PDF p.6", "Chow-Lin", "Bivariate panel VARs", "direct effects"]) {
    assert.ok(allText(e4).includes(s), `entry 4 lacks '${s}'`);
  }
  assert.ok(allText(entry("eccu2013_taxes_impact")).includes("turns positive afterwards and is not significant"));
  assert.ok(allText(entry("eccu2013_investment_model_baseline")).includes("Four-variable panel VAR"));
  const n = allText(entry("narita2014_low_debt"));
  for (const s of ["65 per cent", "essentially zero after two years", "14 countries", "2003–07", "2000–11", "SVAR", "Cumulative government spending multiplier", "converges to"]) assert.ok(n.includes(s), `entry 6 lacks '${s}'`);
  assert.equal(entry("narita2014_low_debt").horizon, "long run");
  for (const id of ["narita2014_tax_impact", "narita2014_tax_long_run"]) assert.ok(allText(entry(id)).includes("All describe a tax cut raising output"), id);
  assert.ok(allText(entry("narita2014_tax_impact")).includes("US elasticity of 2.08"));
  assert.ok(allText(entry("narita2014_spending_impact")).includes("imports leakage at 0.83 in the long run, for the seven countries"));
  assert.equal(entry("narita2014_tax_long_run").horizon, "long run, after 24 quarters");
  assert.equal(entry("narita2014_spending_peak").horizon, "peak, in the seventh quarter");
  const d = allText(entry("dudine_jalles2017_short_run_range"));
  for (const s of ["107 countries, 1980–2014", "1990s", "FMOLS", "pooled mean group", "error-correction", "not significantly different from one"]) assert.ok(d.includes(s), `entry 7 lacks '${s}'`);
  assert.ok(allText(entry("dudine_jalles2017_table3_low_income")).includes("not significantly different from zero, and outliers"));
  const s8 = allText(entry("suriname2019_one_year_1980_2019"));
  for (const s of ["January 1980 to February 2019", "12 lags", "year-on-year log differences", "parallel-market SRD/USD", "weaker in the 1980s", "large standard errors", "footnote 2"]) assert.ok(s8.includes(s), `entry 8 lacks '${s}'`);
  const c = allText(entry("carriere_swallow2016_europe"));
  for (const s of ["31 advanced and 31 emerging", "January 2000 to December 2015", "Local projections", "no Caribbean economies", "Figure 3A", "24 months", "headline CPI", "nominal effective exchange rate"]) assert.ok(c.includes(s), `entry 9 lacks '${s}'`);
  const m = allText(entry("moreno_badia2021_average_em"));
  for (const s of ["(i−γ)/(1+γ)", "effective interest bill over average debt", "150 economies (92 EM, 58 LIDC), 1971–2018", "90 per cent of GDP", "mid-1990s", "two-thirds", "Valuation effects"]) assert.ok(m.includes(s), `entry 10 lacks '${s}'`);
  assert.equal(entry("moreno_badia2021_iqr_pre_gfc").unit, "percentage points");
  assert.equal(entry("moreno_badia2021_average_em").unit, "per cent");
});

// --- Citations ---

test("every entry cites an IMF source with url, title, year, a page or section, read_on and basis", () => {
  for (const p of PUBLISHED_PARAMETERS) {
    const s = p.source;
    assert.equal(s.publisher, "International Monetary Fund", p.id);
    const u = new URL(s.url);
    assert.equal(u.protocol, "https:", `${p.id} url must be https`);
    assert.ok(["www.imf.org", "imf.org", "elibrary.imf.org", "www.elibrary.imf.org"].includes(u.hostname), `${p.id} host ${u.hostname}`);
    assert.ok(s.title.length > 5, p.id);
    assert.ok(Number.isInteger(s.year) && s.year >= 2013 && s.year <= 2021, `${p.id} year ${s.year}`);
    assert.ok((s.printed_page && s.pdf_page) || s.section, `${p.id} has neither a page nor a section`);
    assert.equal(s.read_on, "2026-12-12", p.id);
    assert.equal(s.basis, "imf_published", p.id);
    assert.ok(s.authors.length >= 1, p.id);
  }
  const nar = entry("narita2014_spending_impact").source;
  assert.equal(nar.printed_page, null);
  assert.match(nar.section ?? "", /Chapter 8/);
  assert.match(nar.section ?? "", /no page numbers/);
});

// --- Specific caveats ---

test("the ECCU multivariate investment figures are point estimates with the horizons the paper gives", () => {
  const ids = PUBLISHED_PARAMETERS.filter((p) => p.id.startsWith("eccu2013_investment_model_")).map((p) => p.id);
  assert.equal(ids.length, 5);
  for (const id of ids) {
    const p = entry(id);
    assert.equal(p.low, null, id);
    assert.equal(p.high, null, id);
    assert.equal(typeof p.point, "number", id);
    assert.equal(p.interval, undefined, id);
    assert.ok(p.caveats.includes("The paper prints these figures as point estimates. StatCite builds no range from them."), id);
  }
  const horizons = Object.fromEntries(ids.map((id) => [id, [entry(id).horizon, entry(id).horizon_basis]]));
  assert.deepEqual(horizons, {
    eccu2013_investment_model_baseline: ["long run", "stated"],
    eccu2013_investment_model_taxes_first: ["long run", "stated"],
    eccu2013_investment_model_consumption_first: [null, "not_recorded"],
    eccu2013_investment_model_fed_funds: ["long run", "stated"],
    eccu2013_investment_model_conclusion: [null, "not_recorded"],
  });
  assert.ok(entry("eccu2013_investment_model_baseline").caveats.some((c) => /Figure 2/.test(c) && /24 quarters/.test(c) && /believes/.test(c)));
  for (const id of ["eccu2013_investment_model_consumption_first", "eccu2013_investment_model_conclusion"]) {
    assert.ok(entry(id).caveats.includes("The paper gives no horizon for this figure."), id);
  }
  const ff = entry("eccu2013_investment_model_fed_funds");
  assert.match(ff.method, /US federal funds rate replaces the central bank's monetary policy rate/);
  assert.doesNotMatch(JSON.stringify(ff), /[Ff]our-variable/);
  // No record still claims 24 quarters as a stated horizon.
  assert.ok(!PUBLISHED_PARAMETERS.some((p) => p.id.startsWith("eccu2013_") && /24 quarters/.test(p.horizon ?? "")));
});

test("B1: the WP/21/229 averages are printed without about", () => {
  for (const [id, text] of [["moreno_badia2021_average_em", "−8½"], ["moreno_badia2021_average_lidc", "−9½"]] as const) {
    const p = entry(id);
    assert.equal(p.value_text, text, id);
    assert.equal(p.approximate, false, id);
  }
  assert.ok(!strings(PUBLISHED_PARAMETERS).some((s) => /opens with about/.test(s)), "a caveat still says the sentence opens with about");
});

test("B2: the Suriname figures say around, are cumulative, and cite footnote 2 on p.2", () => {
  const ids = PUBLISHED_PARAMETERS.filter((p) => p.id.startsWith("suriname2019_")).map((p) => p.id);
  assert.equal(ids.length, 4);
  for (const id of ids) {
    const p = entry(id);
    assert.match(p.parameter, /^Cumulative exchange rate pass-through/, id);
    assert.doesNotMatch(JSON.stringify(p), /\babout\b/, `${id} still says about`);
    assert.ok(p.caveats.some((c) => /around/.test(c) && /one-year figures/.test(c)), id);
    assert.match(p.unit, /footnote 2, p\.2, PDF p\.3/, id);
    assert.equal(p.source.table_or_paragraph, "Paragraph 6 (p.3, PDF p.4). The unit is in footnote 2 (p.2, PDF p.3).", id);
    assert.equal(p.approximate, true, id);
  }
  assert.equal(entry("suriname2019_six_months_1980_2019").value_text, "around 0.4");
  assert.equal(entry("suriname2019_six_months_2000_2019").value_text, "around 0.6");
});

test("B3: the Table 3 buoyancies are short run, as the table title states", () => {
  for (const id of ["dudine_jalles2017_table3_advanced", "dudine_jalles2017_table3_emerging", "dudine_jalles2017_table3_low_income"]) {
    const p = entry(id);
    assert.equal(p.horizon, "short run", id);
    assert.equal(p.horizon_basis, "stated", id);
    assert.equal(p.source.table_or_paragraph, "Table 3, Summary Statistics of FMOLS Estimates of Short-Run Buoyancies", id);
    assert.ok(!p.caveats.some((c) => /do not record/.test(c)), id);
  }
  assert.equal(entry("dudine_jalles2017_short_run_range").source.table_or_paragraph, "Text on page 10, citing Table 3");
});

test("B4: the regional pass-through figures are for emerging markets in each region", () => {
  const want: Record<string, [string[], string]> = {
    carriere_swallow2016_asia: [["emerging", "asia"], "emerging Asia"],
    carriere_swallow2016_latin_america: [["emerging", "latin_america"], "emerging Latin America"],
    carriere_swallow2016_europe: [["emerging", "europe"], "emerging Europe"],
  };
  for (const [id, [scope, words]] of Object.entries(want)) {
    const p = entry(id);
    assert.deepEqual(p.scope, scope, id);
    assert.ok(p.parameter.endsWith(words), `${id}: ${p.parameter}`);
    assert.ok(p.scope_text.startsWith(words), `${id}: ${p.scope_text}`);
  }
});

test("item 6: significance is stated for the four-quarter and four-year investment figures only, as StatCite's reading", () => {
  assert.equal(entry("eccu2013_investment_impact").significant, null);
  for (const id of ["eccu2013_investment_impact", "eccu2013_investment_four_quarters", "eccu2013_investment_four_years"]) {
    assert.ok(entry(id).caveats.some((c) => /StatCite reads it as covering the four-quarter and four-year figures/.test(c)), id);
  }
});

// Hand-written citation pins, independent of the golden fixture: the year,
// authors, series and number of each of the seven publications.
const CITATIONS: Array<[string, number, string[], string, string | null]> = [
  ["batini2014_", 2014, ["Batini", "Eyraud", "Forni", "Weber"], "IMF Technical Notes and Manuals", "14/04"],
  ["eccu2013_", 2013, ["Gonzalez-Garcia", "Lemus", "Mrkaic"], "IMF Working Paper", "WP/13/117"],
  ["narita2014_", 2014, ["Machiko Narita"], "IMF book chapter", null],
  ["dudine_jalles2017_", 2017, ["Dudine", "Jalles"], "IMF Working Paper", "WP/17/4"],
  ["suriname2019_", 2019, ["Shibata"], "IMF Country Report", "19/392"],
  ["carriere_swallow2016_", 2016, ["Carri\u00e8re-Swallow", "Gruss", "Magud", "Valencia"], "IMF Working Paper", "WP/16/240"],
  ["moreno_badia2021_", 2021, ["Moreno Badia", "Gamboa Arbelaez", "Xiang"], "IMF Working Paper", "WP/21/229"],
];

test("every record carries its publication's year, authors, series and number", () => {
  let matched = 0;
  for (const p of PUBLISHED_PARAMETERS) {
    const row = CITATIONS.find(([prefix]) => p.id.startsWith(prefix));
    assert.ok(row, `no citation row for ${p.id}`);
    const [, year, authors, series, number] = row;
    assert.equal(p.source.year, year, p.id);
    assert.deepEqual(p.source.authors, authors, p.id);
    assert.equal(p.source.series, series, p.id);
    assert.equal(p.source.number, number, p.id);
    matched++;
  }
  assert.equal(matched, 46);
});

// The golden fixture is generated from the module, so it catches drift only.
// Never regenerate it after an edit to the data without re-reading the IMF
// source for every changed record.
test("the whole dataset matches the golden fixture exactly", () => {
  const golden = JSON.parse(readFileSync(fileURLToPath(new URL("./fixtures/parameter-ranges.golden.json", import.meta.url)), "utf8"));
  assert.deepEqual(JSON.parse(JSON.stringify(PUBLISHED_PARAMETERS)), golden);
});

test("an id that exists but does not match the filters says so", () => {
  const r = publishedParameterRanges("tax_buoyancy", undefined, "moreno_badia2021_average_em");
  assert.equal(r.count, 0);
  assert.match(r.notes[0], /^Entry 'moreno_badia2021_average_em' exists but does not match the filters given\. Its family is interest_growth_differential and its scope is emerging\./);
  const s = publishedParameterRanges(undefined, "eccu", "moreno_badia2021_average_em");
  assert.match(s.notes[0], /exists but does not match the filters given/);
  assert.doesNotMatch(s.notes[0], /Scopes with entries/);
});

test("the EME multipliers name the study they restate, and only they do", () => {
  for (const p of PUBLISHED_PARAMETERS) {
    const should = p.id === "batini2014_eme_spending" || p.id === "batini2014_eme_revenue";
    if (should) {
      assert.deepEqual(p.source.restates, { study: "Ilzetzki (2011)", opened_by_statcite: false }, p.id);
    } else {
      assert.equal(p.source.restates, undefined, `${p.id} claims to restate another study`);
    }
  }
});

test("the regional pass-through figures carry a believed horizon, and the group figures a stated one", () => {
  for (const id of ["carriere_swallow2016_asia", "carriere_swallow2016_latin_america", "carriere_swallow2016_europe"]) {
    const p = entry(id);
    assert.equal(p.horizon_basis, "believed", id);
    assert.ok(p.caveats.some((c) => /states no horizon/.test(c) && /believed, not stated/.test(c)), id);
  }
  for (const id of ["carriere_swallow2016_advanced", "carriere_swallow2016_emerging"]) {
    assert.equal(entry(id).horizon_basis, "stated", id);
    assert.equal(entry(id).horizon, "two years, cumulative", id);
  }
  // Only those three are believed anywhere.
  assert.deepEqual(PUBLISHED_PARAMETERS.filter((p) => p.horizon_basis === "believed").map((p) => p.id).sort(), ["carriere_swallow2016_asia", "carriere_swallow2016_europe", "carriere_swallow2016_latin_america"]);
});

test("the chapter's summary of WP/13/117 is never served", () => {
  const src = readFileSync(fileURLToPath(new URL("../src/core/parameter-ranges.ts", import.meta.url)), "utf8");
  assert.ok(!/0\.2 to 0\.62/.test(src), "the rejected summary figure appears in the data module");
  assert.ok(!/0\.2 to 0\.62/.test(JSON.stringify(publishedParameterRanges())), "the rejected summary figure appears in the output");
  for (const p of PUBLISHED_PARAMETERS.filter((x) => x.id.startsWith("narita2014_"))) {
    assert.ok(p.caveats.some((c) => /summary does not match/.test(c)), `${p.id} lacks the summary caveat`);
  }
});

test("significance is carried only where the research notes state it", () => {
  const stated: Record<string, boolean> = {
    eccu2013_consumption_impact: false,
    eccu2013_consumption_one_year: false,
    eccu2013_investment_four_quarters: true,
    eccu2013_investment_four_years: true,
    eccu2013_taxes_impact: true,
    eccu2013_investment_model_baseline: true,
    eccu2013_investment_model_taxes_first: true,
    eccu2013_investment_model_consumption_first: true,
    eccu2013_investment_model_fed_funds: true,
    eccu2013_investment_model_conclusion: true,
    narita2014_tax_impact: true,
    narita2014_tax_long_run: false,
    narita2014_low_debt: true,
  };
  for (const p of PUBLISHED_PARAMETERS) assert.equal(p.significant, stated[p.id] ?? null, p.id);
});

// --- Prose and quotation limits ---

function strings(x: unknown, out: string[] = []): string[] {
  if (typeof x === "string") out.push(x);
  else if (Array.isArray(x)) x.forEach((v) => strings(v, out));
  else if (x && typeof x === "object") Object.values(x).forEach((v) => strings(v, out));
  return out;
}

test("no quote is longer than 15 words, and the public text keeps the house style", () => {
  for (const p of PUBLISHED_PARAMETERS) {
    for (const q of p.quotes ?? []) {
      assert.ok(q.split(/\s+/).filter(Boolean).length <= 15, `${p.id} quotes more than 15 words: ${q}`);
    }
  }
  const def = LAB_TOOLS.find((t) => t.name === TOOL)!;
  const texts = [...strings(PUBLISHED_PARAMETERS), ...PUBLISHED_PARAMETER_NOTES, def.description];
  const emDash = String.fromCharCode(0x2014);
  for (const t of texts) {
    assert.ok(!t.includes(";"), `semicolon in: ${t}`);
    assert.ok(!t.includes(emDash), `em dash in: ${t}`);
    assert.doesNotMatch(t, /\bquiet(ly)?\b/i, t);
  }
});

// --- The tool on the lab routes ---

for (const path of LAB_ROUTES) {
  test(`${path} ${TOOL} returns every entry with its citation and the notes, with no upstream request`, async () => {
    installStub();
    const { payload, isError } = await tool(path, {});
    assert.equal(isError, false, JSON.stringify(payload));
    assert.equal(payload.count, 46);
    assert.equal(payload.entries.length, 46);
    assert.deepEqual(payload.entries, JSON.parse(JSON.stringify(PUBLISHED_PARAMETERS)));
    const notes = payload.notes.join(" ");
    assert.match(notes, /The tool chooses none of them for you/);
    assert.match(notes, /Read their conditions before comparing them/);
    assert.match(notes, /no upstream request/);
    assert.equal(calls.length, 0, `upstream reached: ${JSON.stringify(calls)}`);
  });

  test(`${path} ${TOOL} filters by family, scope and id`, async () => {
    installStub();
    const fam = await tool(path, { family: "tax_buoyancy" });
    assert.deepEqual(fam.payload.entries.map((e: any) => e.id), PUBLISHED_PARAMETERS.filter((p) => p.family === "tax_buoyancy").map((p) => p.id));
    assert.equal(fam.payload.count, 6);
    const car = await tool(path, { scope: "caribbean" });
    const carIds: string[] = car.payload.entries.map((e: any) => e.id);
    assert.ok(carIds.some((i) => i.startsWith("eccu2013_")) && carIds.some((i) => i.startsWith("suriname2019_")) && carIds.some((i) => i.startsWith("narita2014_")));
    assert.ok(!carIds.some((i) => i.startsWith("carriere_swallow2016_")), "the pass-through panel has no Caribbean economies");
    assert.equal(carIds.length, 4 + 6 + 5 + 6);
    const both = await tool(path, { family: "exchange_rate_pass_through", scope: "suriname" });
    assert.equal(both.payload.count, 4);
    const one = await tool(path, { id: "moreno_badia2021_average_em" });
    assert.equal(one.payload.count, 1);
    assert.equal(one.payload.entries[0].value_text, "−8½");
    assert.deepEqual(one.payload.filters, { family: null, scope: null, id: "moreno_badia2021_average_em" });
    const none = await tool(path, { family: "tax_buoyancy", scope: "eccu" });
    assert.equal(none.isError, false);
    assert.equal(none.payload.count, 0);
    assert.match(none.payload.notes[0], /No entry matches these filters/);
    assert.equal(calls.length, 0);
  });

  test(`${path} ${TOOL} refuses an unknown family, scope, id or argument with the accepted values`, async () => {
    installStub();
    const f = await tool(path, { family: "growth" });
    assert.equal(f.isError, true);
    assert.match(f.payload.error, /Unknown family 'growth'\. Accepted: fiscal_multiplier, tax_buoyancy/);
    assert.deepEqual(f.payload.details.accepted, [...PARAMETER_FAMILIES]);
    const s = await tool(path, { scope: "Barbados" });
    assert.equal(s.isError, true);
    assert.match(s.payload.error, /Unknown scope 'Barbados'/);
    assert.deepEqual(s.payload.details.accepted, [...PARAMETER_SCOPES]);
    const i = await tool(path, { id: "nope" });
    assert.equal(i.isError, true);
    assert.match(i.payload.error, /Unknown id 'nope'/);
    assert.equal(i.payload.details.accepted.length, 46);
    const c = await tool(path, { country: "BRB" });
    assert.equal(c.isError, true);
    assert.match(c.payload.error, /Unknown argument 'country'/);
    assert.equal(calls.length, 0);
  });

  test(`${path} a batch of 20 ${TOOL} calls passes the work budget, because the tool weighs nothing`, async () => {
    installStub();
    // The budget is 15 claim-equivalents and the batch limit 20 messages, so a
    // weight of 1 would refuse the last five calls.
    const batch = Array.from({ length: 20 }, (_, i) => ({ jsonrpc: "2.0", id: i + 1, method: "tools/call", params: { name: TOOL, arguments: {} } }));
    const r = await rpc(path, batch);
    assert.equal(r.status, 200);
    assert.equal((r.json as any[]).length, 20);
    for (const b of r.json as any[]) assert.equal(b.result?.isError, false, JSON.stringify(b).slice(0, 300));
    // And it takes nothing from the budget a revision_records call needs.
    const weight = 1 + Object.keys(IMF_VINTAGE_FLOWS).length;
    const fit = Math.floor(15 / weight);
    const mixed = [
      ...Array.from({ length: 10 }, (_, i) => ({ jsonrpc: "2.0", id: 100 + i, method: "tools/call", params: { name: TOOL, arguments: {} } })),
      ...Array.from({ length: fit }, (_, i) => ({ jsonrpc: "2.0", id: 200 + i, method: "tools/call", params: { name: "revision_records", arguments: { indicator: "gdp_growth", country: "USA", year: "2023" } } })),
    ];
    const m = await rpc(path, mixed);
    for (const b of m.json as any[]) {
      if (b.id >= 200) assert.doesNotMatch(JSON.stringify(b), /more upstream work than one request may make/, `revision_records call ${b.id} was refused`);
    }
  });
}

test(`/mcp does not list or serve ${TOOL}`, async () => {
  installStub();
  const list = await rpc("/mcp", { jsonrpc: "2.0", id: 1, method: "tools/list" });
  assert.ok(!list.text.includes(TOOL), `${TOOL} leaked onto /mcp`);
  const r = await rpc("/mcp", { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: TOOL, arguments: {} } });
  assert.equal(r.json.error?.code, -32602, r.text);
  for (const path of LAB_ROUTES) {
    const l = await rpc(path, { jsonrpc: "2.0", id: 1, method: "tools/list" });
    assert.ok(l.json.result.tools.some((t: { name: string }) => t.name === TOOL), `${path} does not list ${TOOL}`);
    const res = await handleRequest(new Request(`https://statcite.test${path}`, { method: "GET" }), env);
    const get = JSON.parse(await res.text());
    assert.ok(get.tools.includes(TOOL), `${path} GET descriptor does not list ${TOOL}`);
    const init = await rpc(path, { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-11-25" } });
    const text = init.json.result.instructions;
    assert.match(text, new RegExp(TOOL));
    assert.match(text, /That coverage applies to the lab tools that take a country/);
  }
});

test("the lab instructions say this tool's data is static and the WEO tools read live", async () => {
  const init = await rpc("/lab/mcp", { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-11-25" } });
  const text = init.json.result.instructions;
  assert.match(text, /The tool's data is static, read from the IMF documents on 2026-12-12, and it makes no upstream request/);
  assert.match(text, /revision_records and forecast_track_record read their values live/);
});

test("a result is a copy: changing it leaves the data untouched", () => {
  const a = publishedParameterRanges(undefined, undefined, "eccu2013_investment_model_baseline");
  a.entries[0].point = 99;
  a.entries[0].conditions.push("changed");
  a.entries[0].source.url = "https://example.com";
  const b = publishedParameterRanges(undefined, undefined, "eccu2013_investment_model_baseline");
  assert.equal(b.entries[0].point, 0.62);
  assert.ok(!b.entries[0].conditions.includes("changed"));
  assert.equal(b.entries[0].source.url, "https://www.imf.org/external/pubs/ft/wp/2013/wp13117.pdf");
});
