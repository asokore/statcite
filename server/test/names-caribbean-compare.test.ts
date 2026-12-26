// Country names with "&", the Caribbean central bank routes, and what
// compare_sources says about its own sources. Audit of 2026-12-16.

import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { handleRequest, type Env } from "../src/index.ts";
import { _clearMemCache } from "../src/core/upstream.ts";
import { resolveCountry, suggestCountries } from "../src/core/countries.ts";
import { eccbRelated, ECCU_ISO3 } from "../src/core/eccb-related.ts";
import { CARIBSTAT_CATALOGUE, fetchCaribstatSeries, rowNames, selectRow, type CaribstatDoc } from "../src/adapters/caribstat.ts";
import { compareSources, getIndicator, servedWeoEdition } from "../src/core/series.ts";
import { currentEditionNote } from "../src/core/lab.ts";
import { getIndicatorDef } from "../src/core/indicators.ts";
import { toolByName } from "../src/tools.ts";
import { ToolError, type Ctx } from "../src/core/types.ts";
import { dmMetadataBody, dmValuesBody, isDataMapperMetadataUrl, isDataMapperValuesUrl } from "./dm-fixtures.ts";

const ctx: Ctx = { baseUrl: "https://statcite.test", now: () => new Date("2026-12-16T12:00:00Z") };
const env = {
  ASSETS: { fetch: async () => new Response("<!doctype html>", { headers: { "content-type": "text/html" } }) },
  BASE_URL: "https://statcite.test",
} as unknown as Env;
const h = { "content-type": "application/json" };
const ok = (b: unknown) => new Response(typeof b === "string" ? b : JSON.stringify(b), { headers: h });

let calls: string[] = [];
function stub(route: (url: string) => Response | undefined) {
  _clearMemCache();
  calls = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : (input as Request).url;
    calls.push(url);
    return route(url) ?? new Response("{}", { status: 404, headers: h });
  }) as typeof fetch;
}

// ——— country names ———

test("an ampersand and the word 'and' name the same economy", () => {
  for (const [name, iso3] of [
    ["Trinidad & Tobago", "TTO"], ["Antigua & Barbuda", "ATG"], ["Antigua&Barbuda", "ATG"], ["St. Kitts & Nevis", "KNA"],
    ["Saint Vincent & the Grenadines", "VCT"], ["Bosnia & Herzegovina", "BIH"], ["Sao Tome & Principe", "STP"],
    ["Latin America & Caribbean", "LCN"], ["Latin America and Caribbean", "LCN"], ["East Asia and Pacific", "EAS"],
  ]) {
    assert.equal(resolveCountry(name)?.iso3, iso3, name);
  }
});

test("the ampersand reading never joins two economies into one", () => {
  for (const name of ["Barbados & Jamaica", "Trinidad & Barbados", "North & South Korea"]) assert.equal(resolveCountry(name), null, name);
});

test("a one-letter typo offers every economy it could be", () => {
  const a = suggestCountries("Austrlia").join("|");
  assert.match(a, /Australia/);
  assert.match(a, /Austria/);
  const n = suggestCountries("Nigera");
  assert.deepEqual(n.slice(0, 2).sort(), ["Niger (NER)", "Nigeria (NGA)"]);
});

// ——— Caribbean central banks ———

test("the GDP growth pointer exists exactly where the ECCB publishes the table", () => {
  const entry = CARIBSTAT_CATALOGUE.find((e) => e.table === "gva-growth-constant-prices")!;
  for (const iso3 of ECCU_ISO3) {
    assert.equal(eccbRelated("gdp_growth", iso3) === undefined, entry.withheld!.includes(iso3), iso3);
  }
  assert.ok(eccbRelated("gdp_growth", "AIA")!.series[0].id.endsWith(`#${entry.sampleRow}`));
  assert.equal(eccbRelated("gdp_growth", "BRB"), undefined);
});

test("GDP growth for Anguilla points at the ECCB series, even with the World Bank down", async () => {
  stub((url) => {
    if (url.includes("worldbank.org")) return new Response("down", { status: 503 });
    if (isDataMapperMetadataUrl(url)) return ok(dmMetadataBody({ NGDP_RPCH: { label: "g", source: "World Economic Outlook (October 2026)", dataset: "WEO" } }));
    if (isDataMapperValuesUrl(url, "NGDP_RPCH")) return ok(dmValuesBody("NGDP_RPCH", { BRB: { "2024": 4 } }));
    return undefined;
  });
  await assert.rejects(() => getIndicator(ctx, "gdp_growth", "Anguilla"), (e: unknown) => {
    const d = (e as ToolError).details as { related_series?: Array<{ id: string }> };
    return e instanceof ToolError && d.related_series?.[0].id === "caribstat/ECCB/gva-growth-constant-prices/AIA.a#Gross Domestic Product at Market Prices";
  });
  assert.ok(!calls.some((u) => u.includes("worldbank.org")), "the World Bank has nothing for Anguilla, so it is not asked");
});

test("an outage for a covered ECCU member still carries the central bank's pointer", async () => {
  stub(() => new Response("down", { status: 503 }));
  await assert.rejects(() => getIndicator(ctx, "gdp_growth", "Saint Lucia"), (e: unknown) =>
    e instanceof ToolError && e.code === "upstream_unavailable" && /caribstat\/ECCB\/gva-growth-constant-prices\/LCA/.test(e.message));
});

const obs = (from: number, to: number, v: number) => Array.from({ length: to - from + 1 }, (_, i) => ({ period: String(from + i), value: v + i }));
const REPEATED = {
  source: "Central Bank of Barbados", source_id: "cbb", source_url: "https://www.centralbank.org.bb/x", category: "inflation-and-retail-price-index", sheet: "inflation",
  publication_title: "Inflation", country: { iso3: "BRB", name: "Barbados" }, retrieved_at: "2026-11-06", periods: [],
  series: [
    { label: "MOVING AVERAGE", observations: [...obs(1974, 2001, 1), { period: "2002", value: null }] },
    { label: "MOVING AVERAGE", observations: obs(2001, 2022, 2) },
    { label: "POINT TO POINT", observations: obs(2002, 2025, 3) },
    { label: "MOVING AVERAGE", observations: obs(2018, 2024, 4) },
  ],
} as unknown as CaribstatDoc;

test("a bare table id serves the current row of a repeated label, and the rows can be told apart", async () => {
  stub((url) => (url.includes("inflation-and-retail-price-index") ? ok(REPEATED) : undefined));
  const s = await fetchCaribstatSeries("caribstat/CBB/inflation-and-retail-price-index/inflation");
  assert.equal(s.observations.at(-1)!.period, "2024", "never the row that ends in 2001, and never a different measure that runs later");
  assert.equal(s.defaultRow!.selector, "MOVING AVERAGE[3]");
  assert.equal(s.defaultRow!.repeated, 3);
  assert.deepEqual(rowNames(REPEATED, true), [
    "MOVING AVERAGE[1] (1974 to 2001)", "MOVING AVERAGE[2] (2001 to 2022)", "POINT TO POINT", "MOVING AVERAGE[3] (2018 to 2024)",
  ]);
  // Every name in the list selects the row it names.
  for (const names of [rowNames(REPEATED), rowNames(REPEATED, true)]) {
    names.forEach((n, i) => assert.deepEqual(selectRow(REPEATED, n).observations, REPEATED.series[i].observations, n));
  }
  assert.throws(() => selectRow(REPEATED, "MOVING AVERAGE"), /\[1\] 1974 to 2001, first value 1/);
});

test("REST and MCP say which of the repeated rows was served", async () => {
  stub((url) => (url.includes("inflation-and-retail-price-index") ? ok(REPEATED) : undefined));
  const r = await handleRequest(new Request("https://statcite.test/v1/series?id=caribstat/CBB/inflation-and-retail-price-index/inflation"), env);
  const b = (await r.json()) as { series_id: string; notes: string[] };
  assert.equal(r.status, 200);
  assert.ok(b.series_id.endsWith("#MOVING AVERAGE[3]"), b.series_id);
  assert.match(b.notes.join(" "), /this is 'MOVING AVERAGE\[3\]', the most recent of the 3 rows the source gives that label/);
});

test("rows that share a name and are all current keep the first one", async () => {
  // Six TOTAL rows in one Barbados table are totals of different sections. One
  // publishing a little later must not change what a bare id means.
  const sections = {
    ...REPEATED,
    series: [
      { label: "TOTAL", observations: obs(2012, 2025, 1) },
      { label: "LOANS", observations: obs(2012, 2026, 2) },
      { label: "TOTAL", observations: obs(2012, 2026, 3) },
    ],
  } as unknown as CaribstatDoc;
  stub((url) => (url.includes("inflation-and-retail-price-index") ? ok(sections) : undefined));
  const r = await handleRequest(new Request("https://statcite.test/v1/series?id=caribstat/CBB/inflation-and-retail-price-index/inflation"), env);
  const b = (await r.json()) as { series_id: string; notes: string[]; observations: { period: string }[] };
  assert.ok(b.series_id.endsWith("#TOTAL[1]"), b.series_id);
  assert.equal(b.observations.at(-1)!.period, "2025");
  assert.match(b.notes.join(" "), /this is the table's first row, 'TOTAL\[1\]'/);
  assert.doesNotMatch(b.notes.join(" "), /most recent of/);
});

// ——— search and fetch ———

const search = async (query: string) => ((await toolByName.get("search")!.handler(ctx, { query })) as { results: Array<{ id: string; title: string; url: string }> }).results;

test("search never offers Anguilla or Montserrat an id fetch is known to refuse", async () => {
  for (const q of ["anguilla gdp growth", "montserrat inflation", "anguilla government debt", "montserrat population", "anguilla government revenue"]) {
    const r = await search(q);
    for (const { id } of r) {
      const m = /^indicator\/([a-z0-9_]+)\/(?:AIA|MSR)$/.exec(id);
      if (m) assert.equal(getIndicatorDef(m[1])!.datamapper?.[1], "FM", `${q}: ${id}`);
    }
    assert.equal(new Set(r.map((x) => x.id)).size, r.length, `${q}: no id twice`);
  }
  assert.equal((await search("anguilla gdp growth"))[0].id, "caribstat/ECCB/gva-growth-constant-prices/AIA.a#Gross Domestic Product at Market Prices");
  assert.ok((await search("anguilla government revenue")).some((r) => r.id === "indicator/govt_revenue_gdp/AIA"), "the Fiscal Monitor does cover Anguilla");
});

test("search offers the Caribbean central banks for their own economies only", async () => {
  assert.ok((await search("tourism barbados")).some((r) => r.id.startsWith("caribstat/CBB/")));
  assert.ok((await search("st lucia visitor arrivals")).some((r) => r.id.startsWith("caribstat/ECCB/") && r.id.includes("/LCA.")));
  for (const q of ["inflation", "germany inflation", "jamaica tourism", "caribbean debt", "barbados population", "grenada life expectancy"]) {
    assert.ok(!(await search(q)).some((r) => r.id.startsWith("caribstat/")), q);
  }
});

test("fetch accepts the caribstat ids search returns", async () => {
  stub((url) => (url.includes("caribstat") ? ok(REPEATED) : undefined));
  const r = (await toolByName.get("fetch")!.handler(ctx, { id: "caribstat/CBB/inflation-and-retail-price-index/inflation#POINT TO POINT" })) as { text: string; url: string };
  assert.match(r.text, /2025: 26/);
  assert.match(r.text, /CITATION: Central Bank of Barbados/);
  assert.equal(r.url, "https://www.centralbank.org.bb/x");
  await assert.rejects(() => Promise.resolve(toolByName.get("fetch")!.handler(ctx, { id: "worldbank/SP.POP.TOTL" })), /Unrecognized id/);
});

// ——— compare_sources ———

const wb = (id: string, rows: Array<[string, number]>) =>
  ok([{ page: 1, lastupdated: "2026-10-01" }, rows.map(([date, value]) => ({ indicator: { id, value: id }, country: { id: "BB", value: "Barbados" }, countryiso3code: "BRB", date, value }))]);
const dbn = (edition: string) => ok({ series: { docs: [{ series_code: "BRB.GGXWDG_NGDP.pcent_gdp", series_name: "Debt", dataset_code: `WEO:${edition}`, dataset_name: "WEO by countries", provider_code: "IMF", period: ["2022", "2023"], value: [115, 110] }] } });
function stubDebt(edition: string, dbnomics = true) {
  stub((url) => {
    if (isDataMapperMetadataUrl(url)) return ok(dmMetadataBody({ GGXWDG_NGDP: { label: "Debt", source: "World Economic Outlook (October 2026)", dataset: "WEO" } }));
    if (isDataMapperValuesUrl(url, "GGXWDG_NGDP")) return ok(dmValuesBody("GGXWDG_NGDP", { BRB: { "2022": 114, "2023": 107, "2031": 70 } }));
    if (url.includes("worldbank.org")) return ok([{ page: 1, total: 0 }, null]);
    if (url.includes("db.nomics.world")) return dbnomics ? dbn(edition) : new Response("down", { status: 503 });
    return undefined;
  });
}

test("one source in the chain is not described as others failing", async () => {
  stub((url) => (url.includes("worldbank.org") ? wb("SL.UEM.TOTL.ZS", [["2022", 4], ["2023", 3.2]]) : undefined));
  const r = await compareSources(ctx, "unemployment_rate", "Barbados", "2023");
  assert.equal(r.results.length, 1);
  const notes = r.notes.join(" ");
  assert.match(notes, /one source for this indicator and economy/);
  assert.doesNotMatch(notes, /error fields/);
});

test("CONTROL: a source that failed is still described as a failure", async () => {
  stubDebt("2026-04", false);
  const r = await compareSources(ctx, "govt_debt_gdp", "Barbados", "2023");
  assert.ok(r.results.some((x) => !x.ok));
  assert.match(r.notes.join(" "), /Only one source responded.*error fields say why/);
});

test("two WEO editions are named as one source revised", async () => {
  stubDebt("2026-04");
  const r = await compareSources(ctx, "govt_debt_gdp", "Barbados", "2023");
  const notes = r.notes.join(" ");
  assert.match(notes, /WEO 2026-10/);
  assert.match(notes, /WEO 2026-04/);
  assert.match(notes, /the IMF's own revision/);
  stubDebt("2026-10");
  assert.match((await compareSources(ctx, "govt_debt_gdp", "Barbados", "2023")).notes.join(" "), /not a second confirmation/);
});

test("the Fiscal Monitor is never called the World Economic Outlook", () => {
  const made = (series_id: string, dataset: string) => ({ series_id, citation: { dataset } }) as unknown as Parameters<typeof servedWeoEdition>[0];
  assert.equal(servedWeoEdition(made("imf/GGR_G01_GDP_PT", "Fiscal Monitor (October 2026)")), undefined);
  assert.equal(servedWeoEdition(made("imf/GGXWDG_NGDP", "World Economic Outlook (October 2026)")), "2026-10");
  assert.equal(servedWeoEdition(made("dbnomics/IMF/WEO:2025-04/JAM.GGR_NGDP.pcent_gdp", "WEO")), "2025-04");
});

test("every row of every catalogued table is selected by the name it is listed under", () => {
  const tables = JSON.parse(readFileSync(new URL("./fixtures/caribstat-rows.json", import.meta.url), "utf8")) as Record<string, string[]>;
  // Two Barbados sheets the fixture does not hold, as published: one row with no
  // label, and two labels printed twice in different capitals.
  tables["b2e"] = ["Demand Deposits", "Total Deposit Liabilities", ""];
  tables["financial-account-summary"] = ["Financial Account Balance", "Net acquisition of financial assets", "Net incurrence of liabilities", "Net Acquisition of Financial Assets", "Net Incurrence of Liabilities"];
  for (const [table, labels] of Object.entries(tables)) {
    if (!Array.isArray(labels)) continue;
    const doc = { table_id: table, country: { iso3: "BRB", name: "Barbados" }, series: labels.map((label, i) => ({ label, observations: [{ period: "2024", value: i }] })) } as unknown as CaribstatDoc;
    rowNames(doc).forEach((n, i) => {
      const got = selectRow(doc, n);
      assert.equal(got.observations[0].value, i, `${table} #${n}`);
      // The label it is served under pastes back to the same row.
      assert.equal(selectRow(doc, got.label).observations[0].value, i, `${table} ${got.label}`);
    });
  }
});

test("a label printed in two spellings is selected by its own", () => {
  const doc = { ...REPEATED, series: [{ label: "Net assets", observations: [{ period: "2024", value: 1 }] }, { label: "Net Assets", observations: [{ period: "2024", value: 2 }] }] } as unknown as CaribstatDoc;
  assert.equal(selectRow(doc, "Net Assets").observations[0].value, 2);
  assert.equal(selectRow(doc, "Net assets").observations[0].value, 1);
  assert.equal(selectRow(doc, "Net assets[2]").observations[0].value, 2, "an id that worked before still works");
  assert.throws(() => selectRow(doc, "NET ASSETS"), /matches 2 different rows/);
  assert.throws(() => selectRow(doc, "Net assets[3]"), /occurs 2 time/);
});

test("the fiscal-year example is the year compared, not the latest in the window", async () => {
  stubDebt("2026-10");
  const r = await compareSources(ctx, "govt_debt_gdp", "Barbados", "2022");
  const basis = r.notes.filter((n) => n.includes("The IMF files "));
  assert.ok(basis.length > 0, r.notes.join("\n"));
  for (const n of basis) assert.match(n, /Here 2022 is FY2021\/22\./);
});

test("each source's own notes travel, the fiscal-year basis among them", async () => {
  stubDebt("2026-10");
  const r = await compareSources(ctx, "govt_debt_gdp", "Barbados", "2023");
  assert.ok(r.notes.some((n) => n.startsWith(`${r.results[0].source}: `) && /FY2022\/23/.test(n)), r.notes.join("\n"));
});

test("an unreadable period is refused, never dropped", async () => {
  stubDebt("2026-10");
  for (const p of ["FY2023", "latest", "20235", "2023/24", "2023-24", "2023-2024", "2023-", "2010-11", "2009-10", "1999-00"]) {
    await assert.rejects(() => compareSources(ctx, "govt_debt_gdp", "BRB", p), (e: unknown) => e instanceof ToolError && e.code === "invalid_parameter", p);
  }
  for (const p of ["2023", "2023-06", "2023-12", "2023-06-30", "2023-Q2"]) assert.equal((await compareSources(ctx, "govt_debt_gdp", "BRB", p)).period, "2023", p);
});

test("REST does not cache a comparison that is missing a source", async () => {
  const q = "https://statcite.test/v1/compare?indicator=govt_debt_gdp&country=BRB&period=2023";
  stubDebt("2026-10", false);
  assert.match((await handleRequest(new Request(q), env)).headers.get("cache-control") ?? "", /no-store/);
  stubDebt("2026-10");
  assert.match((await handleRequest(new Request(q), env)).headers.get("cache-control") ?? "", /max-age=3600/);
});

// ——— lab ———

test("the lab says where the current edition of each indicator is served", () => {
  const note = (k: string) => currentEditionNote(getIndicatorDef(k) as Parameters<typeof currentEditionNote>[0]);
  assert.match(note("govt_debt_gdp"), /served live by get_indicator/);
  assert.match(note("fiscal_balance_gdp"), /served live by get_indicator/);
  assert.match(note("gdp_growth"), /'imf\/NGDP_RPCH'/);
  assert.match(note("current_account_gdp"), /'imf\/BCA_NGDPD'/);
  assert.match(note("govt_revenue_gdp"), /Fiscal Monitor/);
  assert.match(note("govt_expenditure_gdp"), /Fiscal Monitor/);
});
