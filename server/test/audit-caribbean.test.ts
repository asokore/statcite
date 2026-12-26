// The Caribbean tables: rows under the bank's own labels, units, the sheets a
// caller can be told about, and the right row first for an ordinary question.
// fixtures/cbb-rows.json holds the row labels and one period of figures, as
// collected from the Central Bank of Barbados.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  _clearReviewsBackoff, CARIBSTAT_CATALOGUE, CBB_UNIT_NOTE, fetchCaribstatSeries, searchCaribstat, selectRow,
} from "../src/adapters/caribstat.ts";
import { getSeries, searchIndicators } from "../src/core/series.ts";
import { _clearMemCache } from "../src/core/upstream.ts";
import { toolByName } from "../src/tools.ts";

type Rows = Array<[string, number | null]>;
const read = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), "utf8"));
const SHEETS = read("cbb-rows") as Record<string, { period: string; rows: Rows }>;
const ECCB_ROWS = read("caribstat-rows") as Record<string, string[]>;
const CBB = CARIBSTAT_CATALOGUE.filter((e) => e.provider === "CBB");
const ECCU = { AIA: "Anguilla", ATG: "Antigua and Barbuda", DMA: "Dominica", GRD: "Grenada", KNA: "St Kitts and Nevis", LCA: "St Lucia", MSR: "Montserrat", VCT: "St Vincent" };

const ctx = { baseUrl: "https://statcite.test", surface: "mcp", now: () => new Date("2026-12-26T00:00:00Z") } as never;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** The mirror, holding the collected rows. `change` edits one sheet's rows. */
function stub(change: Record<string, (rows: Rows) => Rows> = {}) {
  _clearMemCache();
  _clearReviewsBackoff();
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.includes("/data/reviews.json")) return json({ version: 1, reviews: [] });
    const key = /\/data\/cbb\/(.+)\.json/.exec(url)?.[1] ?? "";
    if (!SHEETS[key]) return json({ error: "not found" }, 404);
    const { period, rows } = SHEETS[key];
    const [category, sheet] = key.split("/");
    return json({
      source: "Central Bank of Barbados", source_id: "cbb", source_url: "https://www.centralbank.org.bb/x", category, sheet,
      publication_title: "A bank table", published_at: "2026-11-28", country: { iso3: "BRB", name: "Barbados" }, retrieved_at: "2026-12-01", periods: [period],
      series: (change[key]?.(rows) ?? rows).map(([label, value]) => ({ label, observations: [{ period, value }] })),
    });
  }) as typeof fetch;
}
const serve = (sheet: string, row?: string) => getSeries(ctx, `caribstat/CBB/${sheet}${row === undefined ? "" : `#${row}`}`);
const value = async (sheet: string, row: string) => (await serve(sheet, row)).observations.at(-1)!.value!;
const labels = async (sheet: string) => (await fetchCaribstatSeries(`caribstat/CBB/${sheet}`)).doc.series.map((s) => s.label);
const near = (a: number, b: number, tolerance = 0.06) => assert.ok(Math.abs(a - b) <= tolerance, `${a} is not ${b}`);
const refusal = async (sheet: string, row: string) => {
  const e = await serve(sheet, row).then(() => undefined, (x) => x as Error & { details?: Record<string, unknown> });
  assert.ok(e, `${sheet}#${row} must be refused`);
  return e;
};
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

// ——— Trade in goods, sheet g1 ———

test("the Barbados trade totals carry the workbook's labels, and exports less imports is the balance", async () => {
  stub();
  const g1 = "trade-in-goods-barbados/g1";
  assert.deepEqual(await labels(g1), ["Imports (CIF)", "Exports (FOB): Total", "Exports (FOB): Domestic", "Exports (FOB): Re-Exports", "Balance of Visible Trade"]);
  near((await value(g1, "Exports (FOB): Total")) - (await value(g1, "Imports (CIF)")), await value(g1, "Balance of Visible Trade"), 1e-6);
  near((await value(g1, "Exports (FOB): Domestic")) + (await value(g1, "Exports (FOB): Re-Exports")), await value(g1, "Exports (FOB): Total"), 1e-6);
  const imports = await serve(g1, "Imports (CIF)");
  assert.match(imports.name, /Imports \(CIF\)$/);
  assert.match(imports.citation.citation_text, /Imports \(CIF\)/);
  for (const [old, now] of [["G3A", "Imports (CIF)"], ["g2", "Exports (FOB): Domestic"], ["G4A", "Exports (FOB): Re-Exports"], ["Total", "Exports (FOB): Total"]]) {
    const s = await serve(g1, old);
    assert.equal(s.series_id, `caribstat/CBB/${g1}#${now}`, `${old} is still accepted and is named for what it is`);
    assert.doesNotMatch(s.citation.citation_text, /G3A|G4A/);
  }
});

// ——— Columns printed in pairs ———

test("the men's column is never served as total employment", async () => {
  stub();
  const d = "labour-statistics/table-i5d";
  const employed = await value("labour-statistics/table-i5", "No. of Persons Employed (000)");
  near((await value(d, "Total: Male")) + (await value(d, "Total: Female")), employed);
  near(await value(d, "Total: Male"), await value("labour-statistics/table-i5", "No. of Male Persons Employed (000)"));
  const e = await refusal(d, "Total");
  assert.match(e.message, /"Total: Male", "Total: Female"/);
  assert.match((await refusal(d, "Employer")).message, /"Employer: Male", "Employer: Female"/);
  assert.ok((await labels(d)).every((l) => /: (Male|Female)$/.test(l)));
  // Each status, men and women together, adds to the two totals.
  const rows = (await fetchCaribstatSeries(`caribstat/CBB/${d}`)).doc.series.map((s) => s.observations[0].value ?? 0);
  near(sum(rows.slice(0, 16)), employed, 0.2);
  // An id cited before for an unlabelled row finds the same figure, named.
  const old = await serve(d, " [9 of 9]");
  assert.equal(old.series_id, `caribstat/CBB/${d}#Total: Female`);
  assert.match((await serve(d)).notes.join(" "), /first row, 'Employer: Male'/);
});

test("persons seeking work by length of search add to the unemployed men and women", async () => {
  stub();
  const e = (await fetchCaribstatSeries("caribstat/CBB/labour-statistics/table-i5e")).doc.series;
  const of = (kind: string) => sum(e.filter((s) => s.label.endsWith(`: ${kind}`)).map((s) => s.observations[0].value ?? 0));
  const i5 = (row: string) => value("labour-statistics/table-i5", row);
  assert.equal(e.length, 10);
  near(of("Male"), (await i5("Male Labour Force (000)")) - (await i5("No. of Male Persons Employed (000)")), 0.11);
  near(of("Female"), (await i5("Female Labour Force (000)")) - (await i5("No. of Female Persons Employed (000)")), 0.11);
});

test("each interest rate says whether it is the minimum or the maximum", async () => {
  stub();
  const e1 = "interest-rates/e1";
  assert.deepEqual(await labels(e1), [
    "Deposits: Savings: Min", "Deposits: Savings: Max",
    "Deposits: Time: 3 Months: Min", "Deposits: Time: 3 Months: Max", "Deposits: Time: 6 Months: Min", "Deposits: Time: 6 Months: Max",
    "Deposits: Time: 12 Months: Min", "Deposits: Time: 12 Months: Max", "Deposits: Weighted Average",
    "Loans: Prime Lending: Min", "Loans: Prime Lending: Max", "Loans: Mortgage",
    "Loans: Weighted Average: Total Loans", "Loans: Weighted Average: Selected Loans",
  ]);
  for (const pair of ["Deposits: Savings", "Deposits: Time: 3 Months", "Deposits: Time: 6 Months", "Deposits: Time: 12 Months", "Loans: Prime Lending"]) {
    assert.ok((await value(e1, `${pair}: Min`)) <= (await value(e1, `${pair}: Max`)), pair);
  }
  assert.match((await refusal(e1, "Loans: Prime Lending")).message, /Prime Lending: Min.*Prime Lending: Max/);
  await refusal(e1, "(Percentage Per Annum): (Percentage Per Annum)");
  assert.ok((await serve(e1, "(Percentage Per Annum): Weighted Average")).series_id.endsWith("#Deposits: Weighted Average"));
});

test("deposits by holder keep transferable and other deposits apart, and add to the bank's totals", async () => {
  for (const sheet of ["bankdeptot", "cudeposits", "partiiideptot"]) {
    stub();
    const { doc } = await fetchCaribstatSeries(`caribstat/CBB/commercial-banks-deposit-liabilities/${sheet}`);
    const total = (label: string) => doc.series.find((s) => s.label.replace(/ +/g, " ") === label)!.observations[0].value ?? 0;
    const parts = doc.series.filter((s) => / (Transferable|Other)$/.test(s.label));
    assert.equal(parts.length, 16, sheet);
    near(sum(parts.map((s) => s.observations[0].value ?? 0)), total("Total Deposits"), 1);
    near(sum(parts.slice(0, 4).map((s) => s.observations[0].value ?? 0)), total("Total Money Issuers"), 1);
    assert.match((await refusal(`commercial-banks-deposit-liabilities/${sheet}`, "Central Bank")).message, /Central Bank: Transferable.*Central Bank: Other/);
  }
});

test("the other corrected rows equal what their new labels say", async () => {
  stub();
  const reserves = (await fetchCaribstatSeries("caribstat/CBB/international-reserves/internationalreserves")).doc.series.map((s) => s.observations[0].value ?? 0);
  near(sum([3, 4, 5, 6, 10, 11, 12, 13].map((i) => reserves[i])), await value("international-reserves/internationalreserves", "GROSS FOREIGN ASSETS: TOTAL"), 1);
  const ld = "statistics/loans-deposits";
  near((100 * (await value(ld, "ODCs LOANS: FOREIGN CURRENCY"))) / (await value(ld, "ODCs DEPOSIT LIABILITIES: FOREIGN CURRENCY")), await value(ld, "LOAN/DEPOSIT RATIO (%): FOREIGN CURRENCY"), 1e-6);
  for (const sheet of ["statistics/b2f", "statistics/b3f"]) {
    for (const kind of ["Fixed Income Securities", "Shares & Other Equity (Excl. Venture Capital)", "Derivatives"]) {
      const parts = await Promise.all(["BARBADOS", "USA", "CARICOM AND WIDER CARIBBEAN", "OTHER"].map((c) => value(sheet, `${c}: ${kind}`)));
      near(sum(parts), await value(sheet, `TOTAL: ${kind}`), 1e-3);
    }
  }
  const dcs = "depository-corporations-survey/dcs-broadmoney";
  near((await value(dcs, "Net Claims on Central Govt.")) + (await value(dcs, "Claims on Other Sectors")), await value(dcs, "DOMESTIC CLAIMS: Total"), 1e-3);
  const h1 = (await fetchCaribstatSeries("caribstat/CBB/tourism/h1-processing")).doc.series;
  near(sum(h1.slice(0, 11).map((s) => s.observations[0].value ?? 0)), await value("tourism/h1-processing", "Total Long-Stay Arrivals: Total"), 1e-6);
  const cards = (await fetchCaribstatSeries("caribstat/CBB/commercial-banks-deposit-liabilities/b2c5")).doc.series.filter((s) => s.label.startsWith("Total Number of Cards Issued: "));
  near(sum(cards.slice(1).map((s) => s.observations[0].value ?? 0)), cards[0].observations[0].value!, 1e-6);
});

test("a file collected again with the right labels is served as it stands", async () => {
  const printed: Record<string, string[]> = {};
  stub();
  for (const sheet of ["trade-in-goods-barbados/g1", "labour-statistics/table-i5d", "interest-rates/e1"]) printed[sheet] = await labels(sheet);
  stub(Object.fromEntries(Object.entries(printed).map(([k, names]) => [k, (rows: Rows) => rows.map(([, v], i): [string, number | null] => [names[i], v])])));
  for (const [sheet, names] of Object.entries(printed)) assert.deepEqual(await labels(sheet), names);
  // Right, in words of the bank's own that the table does not know.
  stub({ "trade-in-goods-barbados/g1": (rows) => rows.map(([, v], i) => [["Imports", "All exports", "Domestic exports", "Re-exports", "Balance"][i], v]) });
  assert.deepEqual(await labels("trade-in-goods-barbados/g1"), ["Imports", "All exports", "Domestic exports", "Re-exports", "Balance"]);
});

test("a sheet whose rows have moved is never given a wrong label", async () => {
  const added = (rows: Rows): Rows => [["New Status", 1], ["", 2], ...rows];
  stub({ "labour-statistics/table-i5d": added, "tourism/h1-processing": (rows) => [["Argentina", 5], ...rows] });
  const d = "labour-statistics/table-i5d";
  assert.deepEqual(await labels(d), ["New Status"], "the rows still under an old label are withheld");
  for (const row of ["Total", "[2 of 10]"]) {
    const e = await refusal(d, row);
    assert.match(e.message, /layout has changed/);
    assert.deepEqual(e.details?.available_rows, ["New Status"]);
  }
  // A label that was only incomplete stays as published.
  assert.equal(await value("tourism/h1-processing", "Total"), 47941);
  assert.ok(!(await labels("tourism/h1-processing")).some((l) => l.startsWith("Total Long-Stay")));
});

test("a column the workbook gives no heading is refused, and says why", async () => {
  stub();
  for (const [sheet, n] of [["inflation-and-retail-price-index/jul2018-avg-rw", 13], ["commercial-banks-provisional-deposit-liabilities/b2e", 16]] as const) {
    const names = await labels(sheet);
    assert.equal(names.length, n);
    assert.ok(names.every((l) => l.trim()), sheet);
    assert.match((await refusal(sheet, "[1]")).message, /prints no heading for that column/);
  }
});

// ——— Units ———

test("two Barbados sheets a thousand times apart each state their unit", async () => {
  stub();
  const thousands = await serve("international-reserves/nda", "NIR");
  const millions = await serve("statistics/monetaryauthorities", "NET INTERNATIONAL RESERVES");
  assert.equal(thousands.unit, "BD$000");
  assert.equal(millions.unit, "BD$ millions");
  near(thousands.observations[0].value! / 1000, millions.observations[0].value!, 1);
  assert.ok(!thousands.notes.includes(CBB_UNIT_NOTE));
});

test("a mark in the row's own label wins over the sheet, and a row with no printed unit says so", async () => {
  stub();
  for (const [sheet, row, unit] of [
    ["labour-statistics/table-i5", "Unemployment Rates (%)", "%"],
    ["labour-statistics/table-i5", "No. of Persons Employed (000)", "'000 persons"],
    ["statistics/loans-deposits", "LOAN/DEPOSIT RATIO (%): FOREIGN CURRENCY", "%"],
    ["inflation-and-retail-price-index/jul2018-eop-rw", "All Items", "Index (July 2018 = 100)"],
    ["inflation-and-retail-price-index/jul2018-eop-rw", "12-Month Inflation", "%"],
    ["interest-rates/e1", "Loans: Mortgage", "% per annum"],
    ["exchange-rates-cbob/e3", "US$", "BD$ per unit of the named currency"],
  ]) {
    const s = await serve(sheet, row);
    assert.equal(s.unit, unit, `${sheet}#${row}`);
    assert.ok(!s.notes.includes(CBB_UNIT_NOTE));
  }
  for (const [sheet, row] of [
    ["gross-domestic-product/real-gdp-2016-prices", "Real Gross Domestic Product per Capita"],
    ["tourism/h1-processing", "U.S.A"],
    ["commercial-banks-deposit-liabilities/b2c5", "Total Number of Cards Issued: Gold"],
  ]) {
    const s = await serve(sheet, row);
    assert.equal(s.unit, null, `${sheet}#${row}`);
    assert.ok(s.notes.includes("The unit is not recorded here. Check the bank's table before quoting this value."), `${sheet}#${row}`);
  }
  // The two sheets print the same inflation figures, one under "INFLATION RATE %".
  assert.equal(await value("inflation-and-retail-price-index/jul2018-eop-rw", "12-Month Inflation"), await value("inflation-and-retail-price-index/inflation", "12 MONTH MOVING AVERAGE[4]"));
});

test("every catalogued Barbados sheet has a unit or the note", async () => {
  const without: string[] = [];
  for (const e of CBB) {
    for (const sheet of e.sheets!) {
      _clearMemCache();
      _clearReviewsBackoff();
      globalThis.fetch = (async () => json({
        source: "Central Bank of Barbados", source_id: "cbb", source_url: "https://www.centralbank.org.bb/x", category: e.table, sheet,
        country: { iso3: "BRB", name: "Barbados" }, retrieved_at: "2026-12-01", periods: ["2024"], reviews: [],
        series: [{ label: "A row", observations: [{ period: "2024", value: 1 }] }],
      })) as typeof fetch;
      const s = await serve(`${e.table}/${sheet}`);
      assert.notEqual(Boolean(s.unit), s.notes.includes(CBB_UNIT_NOTE), `${e.table}/${sheet}: a unit or the note, never both or neither`);
      if (!s.unit) without.push(`${e.table}/${sheet}`);
    }
  }
  assert.deepEqual(without.sort(), ["labour-statistics/table-i5f", "tourism/h1-processing"], "the sheets that print no unit");
});

// ——— Finding a sheet ———

test("a Barbados search result names the sheets, and a wrong sheet name gets that table's own", async () => {
  stub();
  const reserves = (await searchIndicators(ctx, "gross international reserves Barbados", { includeDbnomics: false })).results.find((r) => r.id.includes("/international-reserves/"))!;
  assert.match(reserves.description!, /sheets: nda, internationalreserves/);
  assert.match((await searchIndicators(ctx, "Barbados labour", { includeDbnomics: false })).results.find((r) => r.id.includes("/labour-statistics/"))!.description!, /table-i5c2/);
  const wrong = await refusal("international-reserves/ir", "x");
  assert.match(wrong.message, /has these sheets: nda, internationalreserves\./);
  assert.doesNotMatch(wrong.message, /consumer-price-index/);
  const table = await refusal("reserves/ir", "x");
  assert.match(table.message, /tables are: .*international-reserves/);
  const eccb = await getSeries(ctx, "caribstat/ECCB/consumer-price-index/GRD.m").catch((e) => e as Error) as Error;
  assert.match(eccb.message, /annual and quarterly only/, "the ECCB sentence stays with the ECCB");
});

// ——— The right row first ———

test("every mapped row exists, under a topic that search scores and a sheet the table has", async () => {
  stub();
  let checked = 0;
  for (const e of CARIBSTAT_CATALOGUE) {
    for (const [topic, { row, sheet }] of Object.entries(e.rows ?? {})) {
      assert.ok(e.topics.includes(topic), `${e.table}: '${topic}' is mapped but is not a topic, so it can never match`);
      if (e.provider === "ECCB") {
        assert.equal(sheet, undefined, `${e.table}: an ECCB table has no sheets`);
        const doc = { table_id: e.table, country: { iso3: "AIA", name: "test" }, series: ECCB_ROWS[`ECCB/${e.table}`].map((label) => ({ label, observations: [] })) } as never;
        assert.equal(selectRow(doc, row).label, row, `${e.table}: ${row}`);
      } else {
        assert.ok(e.sheets!.includes(sheet!), `${e.table}: '${topic}' needs a sheet the table has`);
        assert.equal((await fetchCaribstatSeries(`caribstat/CBB/${e.table}/${sheet}#${row}`)).label, row, `${e.table}/${sheet}: ${row}`);
      }
      checked++;
    }
  }
  assert.ok(checked > 40, `${checked} mapped rows`);
});

const search = async (query: string) => ((await toolByName.get("search")!.handler(ctx, { query })) as { results: Array<{ id: string }> }).results.map((r) => r.id);
const CBB_ANSWERS: Record<string, string> = {
  "tourism arrivals": "tourism/h1-processing#Total Long-Stay Arrivals: Total",
  "reserves": "international-reserves/internationalreserves#GROSS INTL RESERVES: GROSS INTL RESERVES",
  "gdp growth": "gross-domestic-product/real-gdp-2016-prices#Gross Domestic Product at Constant Prices",
  "inflation": "inflation-and-retail-price-index/inflation#12 MONTH MOVING AVERAGE[4]",
  "exports": "trade-in-goods-barbados/g1#Exports (FOB): Total",
  "imports": "trade-in-goods-barbados/g1#Imports (CIF)",
  "re-exports": "trade-in-goods-barbados/g1#Exports (FOB): Re-Exports",
  "trade balance": "trade-in-goods-barbados/g1#Balance of Visible Trade",
  "interest rates": "interest-rates/e1#Loans: Weighted Average: Total Loans",
  "treasury bill rate": "interest-rates/e2#Treasury Bill Rate - Barbados*",
  "unemployment": "labour-statistics/table-i5#Unemployment Rates (%)",
};
const ECCB_ANSWERS: Record<string, [table: string, row: string]> = {
  "debt": ["total-public-sector-debt", "Central Government Debt"],
  "external debt": ["total-public-sector-debt", "Public Sector External Debt"],
  "tourism arrivals": ["selected-tourism-statistics", "Total Visitor Arrivals"],
  "reserves": ["international-investment-position", "Reserve assets"],
  "inflation": ["consumer-price-index", "Inflation Rate - end of period"],
  "interest rates": ["interest-rates-deposits-loans", "Discount Rate"],
  "fiscal balance": ["central-government-fiscal-accounts", "Overall Balance (after Grants)"],
  "exports": ["balance-of-payments", "Goods and Services Credit (Exports)"],
  "imports": ["balance-of-payments", "Goods and Services Debit (Imports)"],
};

test("an ordinary question about Barbados gets the bank's own headline row first", async () => {
  for (const [words, answer] of Object.entries(CBB_ANSWERS)) {
    stub();
    const id = `caribstat/CBB/${answer}`;
    assert.equal((await search(`Barbados ${words}`)).find((r) => r.startsWith("caribstat/")), id, words);
    const listed = (await searchIndicators(ctx, `Barbados ${words}`, { includeDbnomics: false })).results.find((r) => r.type === "caribstat_series")!;
    assert.ok(listed.usage!.includes(`"${id}"`), `${words}: ${listed.usage}`);
    assert.ok((await getSeries(ctx, id)).series_id.startsWith(id.replace(/\[4\]$/, "")), "and the id serves");
  }
});

test("an ordinary question about each ECCU economy gets the right ECCB row first", async () => {
  for (const [iso3, name] of Object.entries(ECCU)) {
    for (const [words, [table, row]] of Object.entries(ECCB_ANSWERS)) {
      const [first] = searchCaribstat(`${name} ${words}`);
      assert.deepEqual([first.id, first.entry.sampleRow], [`caribstat/ECCB/${table}/${iso3}.a`, row], `${name} ${words}`);
    }
    assert.ok(searchCaribstat(`${name} exports`).some((h) => h.id.includes("/trade-by-sitc/") && h.entry.sampleRow === "Total Exports"), name);
    assert.ok(searchCaribstat(`${name} imports`).some((h) => h.id.includes("/trade-by-sitc/") && h.entry.sampleRow === "Total Imports"), name);
    assert.ok(!searchCaribstat(`${name} reserves`).some((h) => h.topical && h.entry.table === "summarized-monetary-survey"), "broad money is not reserves");
    assert.ok(!searchCaribstat(`${name} unemployment`).some((h) => h.topical), "the ECCB publishes no unemployment table");
  }
  stub();
  assert.ok((await search("Anguilla reserves")).includes("caribstat/ECCB/international-investment-position/AIA.a#Reserve assets"));
});

test("a question about one Barbados export gets that commodity's row, and imports never an export row", () => {
  const first = (q: string) => {
    const [hit] = searchCaribstat(q);
    return `${hit.id}#${hit.entry.sampleRow}`;
  };
  const trade = "caribstat/CBB/trade-in-goods-barbados";
  for (const [q, want] of [
    ["Barbados sugar exports", `${trade}/g2b#Domestic exports: FOOD AND BEVERAGES: Sugar`],
    ["exports of sugar Barbados", `${trade}/g2b#Domestic exports: FOOD AND BEVERAGES: Sugar`],
    ["Barbados sugar", `${trade}/g2b#Domestic exports: FOOD AND BEVERAGES: Sugar`],
    ["Barbados rum exports", `${trade}/g2b#Domestic exports: FOOD AND BEVERAGES: Rum`],
    ["Barbados molasses exports", `${trade}/g2b#Domestic exports: FOOD AND BEVERAGES: Molasses`],
    ["Barbados sugar imports", `${trade}/g1#Imports (CIF)`],
    ["Barbados rum imports", `${trade}/g1#Imports (CIF)`],
    ["Barbados import of sugar", `${trade}/g1#Imports (CIF)`],
    ["Barbados import of rum", `${trade}/g1#Imports (CIF)`],
    ["sugar imported into Barbados", `${trade}/g1#Imports (CIF)`],
    ["importing molasses Barbados", `${trade}/g1#Imports (CIF)`],
    ["Barbados imports and domestic exports", `${trade}/g1#Imports (CIF)`],
    ["Barbados sugar importers", `${trade}/g1#Imports (CIF)`],
    ["Barbados exports", `${trade}/g1#Exports (FOB): Total`],
    ["Barbados domestic exports", `${trade}/g1#Exports (FOB): Domestic`],
    ["non-performing loans Barbados", "caribstat/CBB/financial-soundness-indicators/core-fis-for-deposit-takers#Nonperforming loans to total gross loans"],
  ]) {
    assert.equal(first(q), want, q);
  }
});

test("no import question is answered with an export row, in either search", async () => {
  stub();
  for (const place of ["Barbados", "Grenada", "Anguilla", "ECCU"]) {
    for (const topic of ["import of sugar", "imported rum", "importing molasses", "imports", "travel imports", "services imports", "imports of services", "import of goods and services", "imported transport services"]) {
      for (const tool of ["search", "search_indicators"]) {
        const { results } = (await toolByName.get(tool)!.handler(ctx, { query: `${place} ${topic}` })) as { results: Array<{ id: string; title: string; usage?: string }> };
        for (const r of results) assert.doesNotMatch(`${r.id} ${r.usage ?? ""}`, /exports_gdp|#[^"]*\bexports?\b/i, `${tool}: ${place} ${topic}`);
      }
    }
  }
  const [services] = searchCaribstat("Grenada travel imports");
  assert.equal(services.entry.sampleRow, "Total EBOPS Services: Imports: TOTAL");
  assert.ok(ECCB_ROWS["ECCB/trade-in-services"].includes(services.entry.sampleRow));
  // Exports asked for by name are still found.
  assert.equal((await search("Grenada services exports"))[0], "indicator/exports_gdp/GRD");
});

test("every answer from the domestic exports sheet says so, and the bank's own label still finds the row", async () => {
  // The fixture's month holds no figure for this sheet, so the rows are given one.
  stub({ "trade-in-goods-barbados/g2b": (rows) => rows.map(([label]) => [label, 1]) });
  const g2b = "trade-in-goods-barbados/g2b";
  for (const row of ["FOOD AND BEVERAGES: Sugar", "food and beverages: sugar", "Domestic exports: FOOD AND BEVERAGES: Sugar", undefined]) {
    const s = await serve(g2b, row);
    assert.equal(s.series_id, `caribstat/CBB/${g2b}#Domestic exports: FOOD AND BEVERAGES: Sugar`);
    for (const text of [s.name, s.citation.series_name, s.citation.citation_text]) assert.match(text, /Domestic exports: FOOD AND BEVERAGES: Sugar/);
  }
  assert.ok((await labels(g2b)).every((l) => l.startsWith("Domestic exports: ")));
  assert.match((await refusal(g2b, "Bicycles")).message, /No row 'Bicycles'/);
  const id = (await search("Barbados sugar")).find((x) => x.includes("/g2b#"))!;
  const f = (await toolByName.get("fetch")!.handler(ctx, { id })) as { title: string; text: string };
  assert.match(f.title, /Domestic exports/);
  assert.match(f.text, /CITATION: .*Domestic exports/);
});

test("the union's code finds the union's tables in both searches", async () => {
  stub();
  for (const [q, table] of [["XCU debt", "total-public-sector-debt"], ["XCU inflation", "consumer-price-index"]]) {
    for (const tool of ["search", "search_indicators"]) {
      const { results } = (await toolByName.get(tool)!.handler(ctx, { query: q })) as { results: Array<{ id: string }> };
      assert.ok(results.some((r) => r.id.startsWith(`caribstat/ECCB/${table}/XCU.a`)), `${tool} ${q}: ${results.map((r) => r.id)}`);
    }
  }
});

test("a query with a topic lists only the tables on it, and a country alone still lists tables", async () => {
  stub();
  const listed = async (q: string) => (await searchIndicators(ctx, q, { includeDbnomics: false })).results.filter((r) => r.type === "caribstat_series").map((r) => r.id);
  assert.deepEqual(await listed("Barbados reserves"), ["caribstat/CBB/international-reserves/internationalreserves"]);
  assert.deepEqual(await listed("Barbados imports"), ["caribstat/CBB/trade-in-goods-barbados/g1"]);
  assert.ok((await search("Barbados reserves")).some((id) => id.startsWith("caribstat/CBB/international-reserves/")));
  assert.equal((await listed("Barbados")).length, 4);
});
