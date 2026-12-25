// formatNumber and byText replace Intl calls that cost more CPU time than the
// Free plan states for a whole request. They must give the same output, so the
// Intl calls they replaced are the expected values here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { transformSync } from "esbuild";
import { byText, formatNumber } from "../src/core/text.ts";
import { searchIndicators } from "../src/core/series.ts";
import { verifyStat } from "../src/core/verify.ts";
import { _clearMemCache } from "../src/core/upstream.ts";
import { fetchDataMapperSeries } from "../src/adapters/datamapper.ts";
import { getEcbAnnualAverage } from "../src/adapters/frankfurter.ts";
import type { Ctx } from "../src/core/types.ts";
import { STANDARD_DM_METADATA, dmValuesBody, isDataMapperMetadataUrl, isDataMapperValuesUrl } from "./dm-fixtures.ts";

const NOW = new Date("2026-07-25T12:00:00Z");
const ctx: Ctx = { baseUrl: "https://statcite.test", now: () => NOW };

function serve(answer: (url: string) => unknown): void {
  _clearMemCache();
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const body = answer(decodeURIComponent(String(input instanceof Request ? input.url : input)));
    return new Response(JSON.stringify(body ?? {}), { status: body === undefined ? 404 : 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
}

const intl = (v: number, d: number) => new Intl.NumberFormat("en-US", { maximumFractionDigits: d });

test("formatNumber writes what toLocaleString writes", () => {
  const formats = [0, 1, 2, 3, 4, 5, 6].map((d) => intl(0, d));
  const same = (v: number) => {
    formats.forEach((f, d) => {
      assert.equal(formatNumber(v, d), f.format(v), `${v} to ${d} places`);
      assert.equal(formatNumber(-v, d), f.format(-v), `${-v} to ${d} places`);
    });
  };
  // Ties, carries, thousands, both ends of the plain decimal form, and no number.
  [0, 0.5, 1.5, 2.5, 0.00005, 0.000049999, 0.00001, 9.99995, 999.99995, 999999.99995, 1.00005, 1.005, 29.15, 91, 1000, 12345.678,
    1e6, 999999.5, 27720709000000, 2 ** 53, 1e15 + 0.5, 1e20, 1e21, 1.5e22, 1e-6, 9.9e-7, 1e-7, 5e-324, NaN, Infinity].forEach(same);
  // A fixed sequence, so a failure can be repeated.
  let seed = 20261225;
  const next = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (let i = 0; i < 4000; i++) same(next() * 10 ** (Math.floor(next() * 28) - 7));
  for (let i = 0; i < 4000; i++) same(Math.round(next() * 1e8) / 10 ** (1 + (i % 6)));
});

test("formatNumber rounds the decimal as written, which toFixed does not", () => {
  assert.equal(formatNumber(1.005, 2), "1.01");
  assert.equal((1.005).toFixed(2), "1.00");
});

test("byText orders period labels as localeCompare does", () => {
  const labels = ["1960", "1999", "2024", "2024-01", "2024-02", "2024-12", "2024-12-31", "2025-01-02", "2024-Q1", "2024-Q4", "2024Q1", "2024Q4", "2024M01", "2024M12", "2024-S1", "outlook", "review"];
  for (const a of labels) for (const b of labels) assert.equal(byText(a, b), Math.sign(a.localeCompare(b)), `${a} against ${b}`);
});

test("formatNumber does not use toLocaleString for ordinary values", () => {
  const real = Number.prototype.toLocaleString;
  Number.prototype.toLocaleString = () => { throw new Error("the slow path was used"); };
  try {
    assert.equal(formatNumber(4.11633838374488, 4), "4.1163");
    assert.equal(formatNumber(27720709000000, 0), "27,720,709,000,000");
    assert.equal(formatNumber(0, 4), "0");
    assert.equal(formatNumber(1e-7, 4), "0");
  } finally {
    Number.prototype.toLocaleString = real;
  }
});

// esbuild drops the comments, so a name in one is not a call. A regular
// expression took "worldbank/*" in a string for the start of a comment and hid
// 300 lines of tools.ts.
const slowCalls = (source: string): string[] =>
  [...transformSync(source, { loader: "ts" }).code.matchAll(/\.localeCompare\b|\.toLocale\w*String\b|\bIntl\b/g)].map((m) => m[0]);

test("nothing on a request path goes back to the slow calls", () => {
  const root = new URL("../src/", import.meta.url);
  const files = readdirSync(root, { recursive: true, encoding: "utf8" })
    .map((f) => f.replaceAll("\\", "/"))
    .filter((f) => f.endsWith(".ts") && !f.startsWith("ui/")); // the citation card runs in the reader's browser
  assert.ok(files.length >= 30, `only ${files.length} source files were read`);
  const found: string[] = [];
  for (const f of files) {
    const source = readFileSync(new URL(f, root), "utf8");
    for (const m of slowCalls(source)) found.push(`${f} ${m}`);
    // The check has to see to the end of every file it reads.
    assert.ok(slowCalls(`${source}\nexport const planted = "a".localeCompare("b");`).length === slowCalls(source).length + 1, f);
  }
  // One is left: formatNumber hands Intl the values String() writes as an exponent.
  assert.deepEqual(found, ["core/text.ts .toLocaleString"]);
  assert.deepEqual(slowCalls('// x.localeCompare(y)\nconst a = "worldbank/*"; const b = new Intl.NumberFormat("en"); const c = "*/";\nexport { a, b, c };'), ["Intl"]);
});

test("an explanation gives 4 decimals below a million and none from it", async () => {
  const at = async (value: number) => {
    serve((url) => (url.includes("api.worldbank.org") ? [{ page: 1, pages: 1, total: 1 }, [{ indicator: { id: "X", value: "x" }, country: { id: "US", value: "United States" }, countryiso3code: "USA", date: "2023", value }]] : undefined));
    return (await verifyStat(ctx, { indicator: "worldbank/X.TEST", country: "USA", period: "2023", claimed_value: 1 })).explanation;
  };
  assert.match(await at(4.11633838374488), /4\.1163\b/);
  assert.match(await at(999999.123456), /999,999\.1235\b/);
  assert.match(await at(1000000.6), /1,000,001(?!\.)/);
});

test("each IMF payload keeps its own last year, taken from every economy", async () => {
  serve((url) => {
    if (isDataMapperMetadataUrl(url)) return JSON.parse(STANDARD_DM_METADATA);
    if (isDataMapperValuesUrl(url, "NGDP_RPCH")) return JSON.parse(dmValuesBody("NGDP_RPCH", { USA: { "2024": 2.8 }, BRB: { "2024": 4, "2031": 2 } }));
    if (isDataMapperValuesUrl(url, "GGXWDG_NGDP")) return JSON.parse(dmValuesBody("GGXWDG_NGDP", { USA: { "2024": 122 }, BRB: { "2029": 80 } }));
  });
  const last = async (code: string) => (await fetchDataMapperSeries(ctx, code, "WEO", "USA", NOW)).horizonYear;
  assert.deepEqual([await last("NGDP_RPCH"), await last("GGXWDG_NGDP"), await last("NGDP_RPCH")], [2031, 2029, 2031]);
});

test("an ECB average names its first and last day whatever order they arrive in", async () => {
  serve(() => ({ rates: { "2020-06-15": { USD: 1.1 }, "2020-12-31": { USD: 1.2 }, "2020-01-02": { USD: 1.3 } } }));
  const r = await getEcbAnnualAverage("EUR", "USD", 2020);
  assert.deepEqual([r.firstDate, r.lastDate, r.days], ["2020-01-02", "2020-12-31", 3]);
});

test("a dataset without a series count is listed without one", async () => {
  serve((url) => (url.includes("/search") ? { results: { docs: [
    { provider_code: "P", provider_name: "P", code: "A", name: "First", nb_series: 5000 },
    { provider_code: "P", provider_name: "P", code: "B", name: "Second", nb_series: null },
  ] } } : undefined));
  const text = (await searchIndicators(ctx, "zzqx")).results.filter((i) => i.type === "dbnomics_dataset").map((i) => i.description?.split("fetch one")[0]);
  assert.deepEqual(text, ["5,000 series. Browse, then ", "Browse, then "]);
});

test("the skill's worked example gives the verdict the service gives", async () => {
  const skill = readFileSync(new URL("../../skill/statcite/SKILL.md", import.meta.url), "utf8");
  const m = /period=2023&value=([\d.]+)`[^`]*`(\w+)`, official (\d+\.\d+)/.exec(skill);
  assert.ok(m, "the example was not found");
  serve((url) => (url.includes("api.worldbank.org") ? [{ page: 1, pages: 1, total: 1 }, [{ indicator: { id: "FP.CPI.TOTL.ZG", value: "Inflation" }, country: { id: "US", value: "United States" }, countryiso3code: "USA", date: "2023", value: 4.11633838374488 }]] : undefined));
  const r = await verifyStat(ctx, { indicator: "inflation_cpi", country: "USA", period: "2023", claimed_value: Number(m[1]) });
  assert.equal(r.verdict, m[2]);
  assert.equal(r.official_value?.toFixed(3), m[3]);
});
