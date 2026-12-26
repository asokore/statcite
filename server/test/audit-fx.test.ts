// fx_convert and inflation_adjust, from the December 2026 audit: figures in a
// unit the currency code no longer means, currencies the euro replaced or the
// ECB stopped quoting, undated rates that are old or mix two periods, averages
// over part of a year, and small figures rounded away. World Bank and ECB
// figures are the real ones, read on 2026-12-26, unless a comment says not.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { fxConvert, type FxResult } from "../src/core/fx.ts";
import { inflationAdjust } from "../src/core/inflation.ts";
import { UpstreamError, _clearMemCache } from "../src/core/upstream.ts";
import { ToolError, toolErrorCode, type Ctx } from "../src/core/types.ts";

const at = (day: string): Ctx => ({ baseUrl: "https://statcite.test", now: () => new Date(`${day}T12:00:00Z`) });
const ctx = at("2026-12-26");

// Today's ECB set, cut down. As upstream, it does not list BGN or RUB.
const LIST = { EUR: "Euro", GBP: "British Pound", INR: "Indian Rupee", ISK: "Icelandic Krona", USD: "United States Dollar" };

/** World Bank PA.NUS.FCRF, local units per US dollar. */
const WB: Record<string, Record<string, number>> = {
  SLE: { 1960: 0.0007143, 2022: 14.05, 2023: 21.3048751103817 },
  TKM: { 1994: 19.2, 2001: 5200 },
  VEN: { 2015: 6.2842, 2017: 9.975, 2021: 2104580.83528659 },
  SYR: { 2010: 11.225, 2022: 2505.74691085873 },
  ZMB: { 1970: 0.7142859, 1971: 0.714285998878894, 1972: 0.000714317499, 2025: 25.2756892021939 },
  LAO: { 1979: 367.499990183311, 1980: 9.99999973287923, 2025: 20444.1366516587 },
  CUB: { 1973: 0.8367, 1974: 0.821999999 },
  MMR: { 2019: 1518, 2020: 1381.61916666666 },
  ETH: { 2023: 54.6, 2024: 82.6013363504764 },
  JAM: { 2024: 156.5, 2025: 160.1 },
  BGR: { 2000: 2.123275, 2008: 1.33711666666666, 2012: 1.52205, 2024: 1.808, 2025: 1.7354 },
  EMU: { 1999: 0.9383, 2012: 0.778338120416812, 2024: 0.9239, 2025: 0.885 },
  IND: { 1999: 43.0554283333333, 2000: 44.941605 },
  ISL: { 2008: 87.9479166666666, 2012: 125.082787013768 },
  RUS: { 1999: 24.6199, 2000: 28.1291666666666, 2021: 73.65435, 2022: 68.48, 2025: 83.65 },
  VNM: { 2023: 23787, 2024: 24164.8858333333 },
};
const CPI: Record<string, Record<string, number>> = {
  // Peru, invented to the size of the real pair: a factor near 3.4e-7.
  PER: { 1985: 0.0000461234, 2021: 136.789 },
};
const wbBody = (iso3: string, id: string, rows: Record<string, number>) => [
  { page: 1, pages: 1, per_page: 1000, total: Object.keys(rows).length, sourceid: "2", lastupdated: "2026-12-16" },
  Object.entries(rows).map(([date, value]) => ({
    indicator: { id, value: id }, country: { id: iso3.slice(0, 2), value: iso3 }, countryiso3code: iso3, date, value, unit: "", obs_status: "", decimal: 2,
  })),
];

/** Frankfurter by path and query. */
const ECB: Record<string, unknown> = {
  "latest?base=EUR&symbols=USD": { base: "EUR", date: "2026-12-24", rates: { USD: 1.0695 } },
  "2025-06-02?base=EUR&symbols=BGN": { base: "EUR", date: "2025-06-02", rates: { BGN: 1.9558 } },
  "2024-06-03?base=BGN&symbols=USD": { base: "BGN", date: "2024-06-03", rates: { USD: 0.55435 } },
  "2021-06-15?base=USD&symbols=RUB": { base: "USD", date: "2021-06-15", rates: { RUB: 72.052 } },
  // What Frankfurter does in the days after a series stops.
  "2022-03-02?base=USD&symbols=RUB": { base: "USD", date: "2022-03-01", rates: { RUB: 105.4 } },
  "2026-01-02?base=EUR&symbols=BGN": { base: "EUR", date: "2025-12-31", rates: { BGN: 1.9558 } },
  "2026-01-02?base=EUR&symbols=USD": { base: "EUR", date: "2026-01-02", rates: { USD: 1.0721 } },
  "2008-01-01..2008-12-31?base=USD&symbols=ISK": { rates: { "2007-12-31": { ISK: 62 }, "2008-01-02": { ISK: 62.2 }, "2008-12-03": { ISK: 148.1 } } },
  "2008-01-01..2008-12-31?base=BGN&symbols=ISK": { rates: { "2007-12-31": { ISK: 46.988 }, "2008-01-02": { ISK: 47.034 }, "2008-12-03": { ISK: 148.28 } } },
  "2000-01-01..2000-12-31?base=USD&symbols=INR": { rates: { "2000-01-13": { INR: 43.523 }, "2000-12-29": { INR: 46.673 } } },
  "2000-01-01..2000-12-31?base=USD&symbols=BGN": { rates: { "2000-07-19": { BGN: 2.1125 }, "2000-12-29": { BGN: 2.1003 } } },
  "2009-01-01..2009-12-31?base=EUR&symbols=USD": { rates: { "2009-01-02": { USD: 1.3866 }, "2009-12-31": { USD: 1.4406 } } },
  "2025-01-01..2025-12-31?base=BGN&symbols=USD": { rates: { "2025-01-02": { USD: 0.5273 }, "2025-12-31": { USD: 0.6005 } } },
  "2026-01-01..2026-12-31?base=EUR&symbols=USD": { rates: { "2026-01-02": { USD: 1.0721 }, "2026-12-24": { USD: 1.0695 } } },
};

let fetched: string[] = [];
/** World Bank years not published yet, added by the test that needs them. */
let later: typeof WB = {};
/** The status of an ECB range while the source is failing. */
let rangeStatus: number | undefined;
beforeEach(() => {
  _clearMemCache();
  fetched = [];
  later = {};
  rangeStatus = undefined;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    fetched.push(url);
    const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });
    if (url.endsWith("frankfurter.dev/v1/currencies")) return json(LIST);
    const ecb = url.split("frankfurter.dev/v1/")[1];
    if (rangeStatus && ecb?.includes("..")) return json({ message: "failing" }, rangeStatus);
    if (ecb) return ECB[ecb] ? json(ECB[ecb]) : json({ message: "not found" }, 404);
    const m = /country\/([A-Z]{3})\/indicator\/([A-Z.]+)\?/.exec(url);
    const rows = m && (m[2] === "FP.CPI.TOTL" ? CPI : WB)[m[1]];
    return rows ? json(wbBody(m[1], m[2], { ...rows, ...later[m[1]] })) : json({ error: `no fixture for ${url}` }, 404);
  }) as typeof fetch;
});

const near = (a: number, b: number, rel = 1e-7) => assert.ok(Math.abs(a - b) <= Math.abs(b) * rel, `${a} is not ${b}`);
/** rate, rate_decimal, the converted amount and the legs must tell one story. */
function agrees(r: FxResult, want: number) {
  near(r.rate, want, 1e-6);
  near(Number(r.rate_decimal), want, 1e-9);
  near(r.converted_amount, r.amount * want, 1e-6);
  if (r.legs) near(r.legs[0].usd_per_unit / r.legs[1].usd_per_unit, want, 1e-9);
}
async function refused(call: Promise<unknown>, message: RegExp): Promise<ToolError> {
  let caught: unknown;
  await call.then(() => assert.fail("answered"), (e: unknown) => { caught = e; });
  assert.ok(caught instanceof ToolError, String(caught));
  assert.match(caught.message, message);
  return caught;
}

// ---- a figure in a unit the code does not mean ----

test("the old leone is 1,000 to the new one, in both directions and in every figure", async () => {
  const wb = 21.3048751103817;
  agrees(await fxConvert(ctx, 1000, "SLE", "USD", "2023"), 1 / wb);
  const old = await fxConvert(ctx, 1000, "SLL", "USD", "2023");
  agrees(old, 1 / (wb * 1000));
  near(old.converted_amount, 0.04693761, 1e-6);
  assert.ok(old.notes.some((n) => /1 SLE is 1,000 SLL/.test(n)), JSON.stringify(old.notes));
  agrees(await fxConvert(ctx, 1, "USD", "SLL", "2023"), wb * 1000);
  const cross = await fxConvert(ctx, 1, "SLE", "SLL", "2023");
  assert.equal(cross.rate, 1000);
  assert.equal(cross.rate_decimal, "1000");
  assert.ok(!(await fxConvert(ctx, 1, "SLE", "USD", "2023")).notes.some((n) => /multiplied/.test(n)));
});

test("years whose World Bank figure is in a dead unit are refused, and say why", async () => {
  // [code, dates refused, what the reason names, code of the error]
  for (const [cur, dates, why, code] of [
    ["VES", ["2015", "2017", "2021", "2021-03-01", undefined], /removed five zeros on 20 August 2018 and six more on 1 October 2021/, "no_published_data"],
    ["TMT", ["1994", "2001", undefined], /old manat \(TMM\)/, "no_published_data"],
    ["ZMW", ["1970", "1971"], /1,000 ZMK are 1 ZMW/, "out_of_range"],
    ["LAK", ["1979"], /earlier kips/, "out_of_range"],
    ["SYP", [undefined], /100 of those pounds are 1 pound today/, "out_of_range"],
  ] as const) {
    for (const date of dates) {
      for (const [from, to] of [["USD", cur], [cur, "USD"], [cur, "BBD"]]) {
        const e = await refused(fxConvert(ctx, 100, from, to, date), why);
        assert.equal(toolErrorCode(e), code, `${from} ${to} ${date}`);
      }
    }
  }
});

test("the years on the right side of a break still answer", async () => {
  agrees(await fxConvert(ctx, 1, "USD", "ZMW", "1972"), 0.000714317499);
  agrees(await fxConvert(ctx, 1, "USD", "LAK", "1980"), 9.99999973287923);
  assert.equal((await fxConvert(ctx, 1, "USD", "ZMW")).rate_date, "2025");
  // The code meant the old pound in 2010, so the figure is right for its year.
  const syp = await fxConvert(ctx, 1, "USD", "SYP", "2010");
  agrees(syp, 11.225);
  assert.ok(syp.notes.some((n) => /used before 1 January 2026/.test(n)), JSON.stringify(syp.notes));
});

// ---- a currency the euro replaced, and one the ECB stopped quoting ----

test("the lev converts to the euro at the fixed legal rate, with no upstream call", async () => {
  for (const date of [undefined, "2026", "2026-01-02"]) {
    const out = await fxConvert(ctx, 100, "BGN", "EUR", date);
    assert.equal(out.converted_amount, 51.129188);
    assert.equal(out.rate_decimal, "0.511291881196");
    assert.equal(out.rate_date, date ?? "2026-12-26");
    const back = await fxConvert(ctx, 100, "EUR", "BGN", date);
    assert.equal(back.rate, 1.95583);
    assert.equal(back.rate_decimal, "1.95583");
    assert.equal(back.precision, "fixed_peg");
    assert.match(back.citations[0].citation_text, /2025\/1409.*eur-lex\.europa\.eu/);
  }
  assert.deepEqual(fetched, []);
  await refused(fxConvert(ctx, 1, "BGN", "EUR", "2027-01-01"), /in the future/);
});

test("the lev against another currency is the euro's rate over 1.95583", async () => {
  const now = await fxConvert(ctx, 100, "BGN", "USD");
  agrees(now, 1.0695 / 1.95583);
  assert.equal(now.rate_date, "2026-12-24");
  assert.equal(now.precision, "daily");
  assert.deepEqual(now.citations.map((c) => c.series_id), ["ECB/EURUSD", "euro-conversion/BGN"]);
  // The day after the last BGN quote, where Frankfurter would repeat it.
  agrees(await fxConvert(ctx, 1, "BGN", "USD", "2026-01-02"), 1.0721 / 1.95583);
  agrees(await fxConvert(ctx, 1, "BGN", "USD", "2026"), (1.0721 + 1.0695) / 2 / 1.95583);
  agrees(await fxConvert(ctx, 1, "BGN", "BBD"), (1.0695 / 1.95583) * 2);
  agrees(await fxConvert(ctx, 1, "BBD", "BGN"), 1.95583 / 1.0695 / 2);
});

test("a day while the ECB still quoted a former currency gets that day's rate", async () => {
  const lev = await fxConvert(ctx, 1, "EUR", "BGN", "2025-06-02");
  assert.equal(lev.rate, 1.9558);
  assert.equal(lev.precision, "daily");
  assert.equal((await fxConvert(ctx, 1, "BGN", "USD", "2024-06-03")).rate, 0.55435);
  assert.equal((await fxConvert(ctx, 1, "USD", "RUB", "2021-06-15")).rate, 72.052);
  near((await fxConvert(ctx, 1, "BGN", "USD", "2025")).rate, 0.5639);
});

test("a day or year after the ECB stopped does not use its last rate", async () => {
  for (const date of ["2022-03-02", "2022-06-15", "2022"]) {
    const r = await fxConvert(ctx, 1, "USD", "RUB", date);
    assert.equal(r.rate, 68.48, date);
    assert.equal(r.legs?.[1].kind, "wb");
  }
  assert.ok(!fetched.some((u) => /symbols=RUB/.test(u)), fetched.join(" "));
});

test("a whole past year the ECB did not quote for the pair takes the World Bank average", async () => {
  // Frankfurter answers 404 for each of these ranges. Version 1.18.1 answered
  // the lev and rouble ones with these rates.
  for (const [from, to, year, want] of [["BGN", "ISK", "2012", 82.18047174], ["RUB", "INR", "1999", 1.74880598], ["EUR", "ISK", "2012", 160.7049478]] as const) {
    const r = await fxConvert(ctx, 100, from, to, year);
    near(r.rate, want, 1e-9);
    agrees(r, want);
    assert.equal(r.rate_date, year);
    assert.equal(r.precision, "annual_average");
    assert.deepEqual(r.legs?.map((l) => l.kind), ["wb", "wb"]);
    agrees(await fxConvert(ctx, 100, to, from, year), 1 / Number(r.rate_decimal));
  }
});

test("only a 404 for a past year is a missing series, and any other failure is an outage", async () => {
  const failure = async (from: string, to: string, year: string) => {
    const e: unknown = await fxConvert(ctx, 1, from, to, year).then(() => assert.fail("answered"), (x: unknown) => x);
    assert.ok(e instanceof UpstreamError, String(e));
    return e.status;
  };
  assert.equal(await failure("EUR", "ISK", "2026"), 404, "this year may only be late");
  for (const status of [400, 429, 503]) {
    rangeStatus = status;
    assert.equal(await failure("BGN", "ISK", "2012"), status);
  }
  assert.ok(!fetched.some((u) => /worldbank/.test(u)), fetched.join(" "));
});

test("a former currency keeps the World Bank's whole year over an ECB average of part of one", async () => {
  const r = await fxConvert(ctx, 100, "BGN", "ISK", "2008");
  agrees(r, 65.7743029154776);
  assert.deepEqual(r.legs?.map((l) => l.kind), ["wb", "wb"]);
});

test("the ECB's first day for the lev is respected, for a day and for a year", async () => {
  for (const date of ["2000", "2000-03-01"]) {
    const r = await fxConvert(ctx, 100, "USD", "BGN", date);
    agrees(r, 2.123275);
    assert.equal(r.legs?.[1].kind, "wb");
  }
  assert.ok(!fetched.some((u) => /symbols=BGN/.test(u)), fetched.join(" "));
});

test("an empty date is no date", async () => {
  for (const [from, to] of [["BGN", "EUR"], ["EUR", "BGN"], ["BGN", "USD"], ["BGN", "JMD"], ["USD", "USD"]]) {
    assert.deepEqual(await fxConvert(ctx, 100, from, to, ""), await fxConvert(ctx, 100, from, to), `${from} ${to}`);
  }
  assert.equal((await fxConvert(ctx, 100, "BGN", "EUR", "")).rate_date, "2026-12-26");
});

test("a year refused for the lev says the lev is converted as the euro", async () => {
  for (const [from, to] of [["BGN", "JMD"], ["BGN", "BBD"]]) {
    const e = await refused(fxConvert(ctx, 100, from, to, "2026"), /^The euro replaced BGN on 2026-01-01\. .*1\.95583 per euro.* Official annual rate for EUR covers 1999–2025; no data for 2026\./);
    assert.equal(e.details?.currency, "BGN");
    assert.equal(toolErrorCode(e), "out_of_range");
  }
  const other = await refused(fxConvert(ctx, 100, "EUR", "JMD", "2026"), /^Official annual rate for EUR/);
  assert.equal(other.details?.currency, "EUR");
});

// ---- no date ----

test("once the World Bank has 2026, the undated lev uses the euro's figure for it", async () => {
  // The 2026 figures are invented. Bulgaria's is in euros, as Croatia's is from 2023.
  const next = at("2027-08-01");
  later = { BGR: { 2026: 0.87 }, JAM: { 2026: 160 } };
  const before = await fxConvert(next, 100, "BGN", "JMD");
  agrees(before, 160.1 / 1.7354);
  assert.equal(before.rate_date, "2025", "the euro area has no 2026 figure yet");
  _clearMemCache();
  later = { ...later, EMU: { 2026: 0.87 } };
  for (const date of [undefined, "2026"]) {
    const r = await fxConvert(next, 100, "BGN", "JMD", date);
    agrees(r, 160 / 0.87 / 1.95583);
    assert.equal(r.rate_date, "2026");
    agrees(await fxConvert(next, 100, "JMD", "BGN", date), (0.87 * 1.95583) / 160);
  }
  assert.ok(!(await fxConvert(next, 100, "BGN", "JMD")).notes.some((n) => /more than two years old/.test(n)));
  // Only those years: the euro area's 1999 figure is no rate for the lev.
  _clearMemCache();
  later = { ...later, MMR: { 1999: 6.2858 } };
  await refused(fxConvert(next, 100, "BGN", "MMK"), /share no year \(BGN 2000–2026, MMK 1999–2020\)/);
});

test("an undated World Bank leg fixes the year for both sides", async () => {
  for (const [from, to] of [["EUR", "JMD"], ["JMD", "EUR"], ["BGN", "JMD"], ["ETB", "EUR"], ["ETB", "JMD"], ["JMD", "ETB"], ["EUR", "ETB"]]) {
    const undated = await fxConvert(ctx, 100, from, to);
    const dated = await fxConvert(ctx, 100, from, to, undated.rate_date);
    assert.equal(undated.rate_decimal, dated.rate_decimal, `${from} ${to}`);
    assert.equal(undated.precision, "annual_average");
    assert.equal(undated.rate_date, from === "ETB" || to === "ETB" ? "2024" : "2025");
  }
  // In 2026 no year of the lev as the euro is out, so the euro area is not asked.
  _clearMemCache();
  fetched = [];
  await fxConvert(ctx, 100, "BGN", "JMD");
  assert.ok(!fetched.some((u) => /country\/EMU/.test(u)), fetched.join(" "));
});

test("two series with no year in common are refused, not mixed", async () => {
  const e = await refused(fxConvert(ctx, 100, "EUR", "CUP"), /share no year \(EUR 1999–2025, CUP 1973–1974\)/);
  assert.equal(toolErrorCode(e), "no_published_data");
});

test("an undated rate more than two years old says which year it is", async () => {
  const stale = (r: FxResult) => r.notes.find((n) => /more than two years old/.test(n));
  for (const [cur, year] of [["CUP", "1974"], ["MMK", "2020"], ["ETB", "2024"]]) {
    for (const [from, to] of [["USD", cur], [cur, "USD"]]) {
      const r = await fxConvert(ctx, 100, from, to);
      assert.equal(r.rate_date, year);
      assert.match(stale(r) ?? "", new RegExp(`Treat the result as a ${year} rate, not a current one`), `${from} ${to}`);
    }
    assert.equal(stale(await fxConvert(ctx, 100, "USD", cur, year)), undefined, "a request for the year knows its year");
  }
  assert.equal(stale(await fxConvert(ctx, 100, "USD", "JMD")), undefined, "2025 is recent");
  // A 2024 average is two years old from 1 July 2026.
  assert.equal(stale(await fxConvert(at("2026-07-01"), 1, "USD", "ETB")), undefined);
  assert.ok(stale(await fxConvert(at("2026-07-02"), 1, "USD", "ETB")));
});

// ---- an average over part of a year ----

test("an ECB average over part of a past year is called one", async () => {
  const r = await fxConvert(ctx, 100, "USD", "ISK", "2008");
  assert.match(r.method, /^Part-year average.*2008-01-02 to 2008-12-03/);
  assert.match(r.citations[0].citation_text, /2008 \(average of 2008-01-02 to 2008-12-03\)/);
  assert.equal(r.notes.length, 1);
  assert.match(r.notes[0], /only from 2008-01-02 to 2008-12-03/);
  assert.doesNotMatch(r.notes[0], /will change/);
  // The same when the ECB started late in a year rather than stopped early.
  const late = await fxConvert(ctx, 100, "USD", "INR", "2000");
  assert.match(late.method, /^Part-year average.*2000-01-13 to 2000-12-29/);
  assert.match(late.notes[0], /only from 2000-01-13 to 2000-12-29/);
  const whole = await fxConvert(ctx, 100, "EUR", "USD", "2009");
  assert.match(whole.method, /^Annual average/);
  assert.deepEqual(whole.notes, []);
});

// ---- small figures ----

test("the printed working gives the rate it states", async () => {
  for (const [from, to, date] of [["USD", "VND", "2024"], ["VND", "USD", "2024"], ["VND", "BBD", "2024"], ["USD", "SLL", "2023"], ["VND", "JMD", "2024"]]) {
    const r = await fxConvert(ctx, 100, from, to, date);
    const m = /rate = \(?([\d./]+)\)?\s?\/\s?\(?([\d./]+)\)? = ([\d.]+)$/.exec(r.method);
    assert.ok(m, r.method);
    const value = (s: string) => s.split("/").map(Number).reduce((a, b) => a / b);
    near(value(m[1]) / value(m[2]), Number(r.rate_decimal), 1e-9);
    near(Number(m[3]), r.rate, 1e-8);
    near(r.rate, Number(r.rate_decimal), 1e-6);
    near(r.converted_amount, r.rate * 100, 1e-6);
  }
});

test("a tiny inflation factor is not rounded to nothing", async () => {
  const r = await inflationAdjust(ctx, 8566.15, 2021, 1985, "PER");
  near(r.factor, 0.0000461234 / 136.789);
  near(r.original_amount * r.factor, r.adjusted_amount);
  const up = await inflationAdjust(ctx, 1, 1985, 2021, "PER");
  near(up.factor, 136.789 / 0.0000461234);
});
